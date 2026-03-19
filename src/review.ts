import * as core from '@actions/core'
import * as github from '@actions/github'
import {Octokit} from '@octokit/action'
import pLimit from 'p-limit'
import {Bot} from './bot.js'
import {Commenter, COMMENT_REPLY_TAG, SUMMARIZE_TAG} from './commenter.js'
import {Inputs, Options, Prompts} from './options.js'
import {scorePR, formatScoreBadge} from './scorer.js'
import {notifySlack} from './slack.js'
import * as tokenizer from './tokenizer.js'

const token = core.getInput('token')
  ? core.getInput('token')
  : process.env.GITHUB_TOKEN
const octokit = new Octokit({auth: `token ${token}`})
const context = github.context
const repo = context.repo

// ─── Severity helpers (Improvement 2) ────────────────────────────────────────

type Severity = 'critical' | 'warning' | 'suggestion' | 'lgtm'

const SEVERITY_EMOJI: Record<Severity, string> = {
  critical: '🔴 **Critical**',
  warning: '🟡 **Warning**',
  suggestion: '💡 **Suggestion**',
  lgtm: '✅ **LGTM**'
}

/**
 * Detects severity from AI response text and prepends the appropriate emoji label.
 * The AI is instructed to start responses with [CRITICAL], [WARNING], [SUGGESTION], or [LGTM].
 */
function tagWithSeverity(response: string): {tagged: string; severity: Severity} {
  const upper = response.toUpperCase()
  let severity: Severity = 'suggestion'

  if (upper.includes('[CRITICAL]')) severity = 'critical'
  else if (upper.includes('[WARNING]')) severity = 'warning'
  else if (upper.includes('[LGTM]') || upper.includes('LGTM!')) severity = 'lgtm'
  else if (upper.includes('[SUGGESTION]')) severity = 'suggestion'

  // Strip the tag from the response text
  const cleaned = response
    .replace(/\[(CRITICAL|WARNING|SUGGESTION|LGTM)\]/gi, '')
    .trim()

  const tagged = `${SEVERITY_EMOJI[severity]}\n\n${cleaned}`
  return {tagged, severity}
}

// ─── Main review function ─────────────────────────────────────────────────────

export const codeReview = async (
  bot: Bot,
  options: Options,
  prompts: Prompts
) => {
  const commenter: Commenter = new Commenter()
  const concurrencyLimit = pLimit(options.openai_concurrency_limit)

  if (
    context.eventName !== 'pull_request' &&
    context.eventName !== 'pull_request_target'
  ) {
    core.warning(`Skipped: ${context.eventName} is not a pull_request event`)
    return
  }
  if (!context.payload.pull_request) {
    core.warning('Skipped: context.payload.pull_request is null')
    return
  }

  const inputs: Inputs = new Inputs()
  inputs.title = context.payload.pull_request.title
  if (context.payload.pull_request.body) {
    inputs.description = commenter.get_description(
      context.payload.pull_request.body
    )
  }
  inputs.system_message = options.system_message

  // Fetch diff
  const diff = await octokit.repos.compareCommits({
    owner: repo.owner,
    repo: repo.repo,
    base: context.payload.pull_request.base.sha,
    head: context.payload.pull_request.head.sha
  })
  const {files, commits} = diff.data
  if (!files) {
    core.warning('Skipped: diff.data.files is null')
    await commenter.comment('Skipped: no files to review', SUMMARIZE_TAG, 'replace')
    return
  }

  // Filter files by path rules
  const filtered_files = files.filter(file => {
    const ok = options.check_path(file.filename)
    if (!ok) core.info(`skip excluded path: ${file.filename}`)
    return ok
  })

  if (filtered_files.length > options.max_files && options.max_files > 0) {
    core.warning('Skipped: too many files to review')
    await commenter.comment(
      "Skipped: too many files to review, can't handle it",
      SUMMARIZE_TAG,
      'replace'
    )
    return
  }

  // Build file review data
  const filtered_files_to_review = (
    await Promise.all(
      filtered_files.map(async file => {
        if (!context.payload.pull_request) return null

        let file_content = ''
        try {
          const contents = await octokit.repos.getContent({
            owner: repo.owner,
            repo: repo.repo,
            path: file.filename,
            ref: context.payload.pull_request.base.sha
          })
          if (
            contents.data &&
            !Array.isArray(contents.data) &&
            contents.data.type === 'file' &&
            contents.data.content
          ) {
            file_content = Buffer.from(contents.data.content, 'base64').toString()
          }
        } catch (error) {
          core.warning(`Failed to get file contents: ${error}`)
        }

        const file_diff = file.patch ?? ''
        const patches: [number, string][] = split_patch(file.patch).map(p => [
          patch_comment_line(p),
          p
        ])

        return patches.length > 0
          ? ([file.filename, file_content, file_diff, patches] as [
              string,
              string,
              string,
              [number, string][]
            ])
          : null
      })
    )
  ).filter(Boolean) as [string, string, string, [number, string][]][]

  if (files_to_review_empty(filtered_files_to_review)) return

  // ── Summarize Stage ──────────────────────────────────────────────────────

  const [, summarize_begin_ids] = await bot.chat(
    prompts.render_summarize_beginning(inputs),
    {}
  )

  const summaryResults = (
    await Promise.all(
      filtered_files_to_review.map(([filename, , file_diff]) =>
        concurrencyLimit(async () => {
          const ins = inputs.clone()
          ins.filename = filename
          ins.file_diff = file_diff
          if (tokenizer.get_token_count(file_diff) >= options.max_tokens_for_extra_content)
            return null
          try {
            const [resp] = await bot.chat(
              prompts.render_summarize_file_diff(ins),
              summarize_begin_ids
            )
            return resp ? ([filename, resp] as [string, string]) : null
          } catch {
            return null
          }
        })
      )
    )
  ).filter(Boolean) as [string, string][]

  if (summaryResults.length > 0) {
    inputs.summary = summaryResults
      .map(([f, s]) => `---\n${f}: ${s}`)
      .join('\n')
  }

  const [finalSummary, finalSummaryIds] = await bot.chat(
    prompts.render_summarize(inputs),
    summarize_begin_ids
  )

  let prScore = null

  if (finalSummary) {
    inputs.summary = finalSummary

    // ── PR Score (Improvement 3) ───────────────────────────────────────────
    if (options.pr_score_enabled) {
      prScore = await scorePR(bot, inputs)
    }

    const scoreBadge = prScore ? formatScoreBadge(prScore) : ''
    const summarize_comment = `${finalSummary}${scoreBadge}

---

Tips:
- Reply on a review comment to ask follow-up questions.
- Mention \`@openai\` at the start of a comment to invite the bot into a conversation.
`
    await commenter.comment(summarize_comment, SUMMARIZE_TAG, 'replace')
  }

  // Release notes
  const [releaseNotes] = await bot.chat(
    prompts.render_summarize_release_notes(inputs),
    finalSummaryIds
  )
  if (releaseNotes && context.payload.pull_request) {
    commenter.update_description(
      context.payload.pull_request.number,
      `### Summary by AI\n\n${releaseNotes}`
    )
  }

  // ── Slack Notification (Improvement 4) ────────────────────────────────────
  if (options.slack_webhook_url && context.payload.pull_request) {
    await notifySlack(options.slack_webhook_url, {
      prTitle: context.payload.pull_request.title,
      prUrl: context.payload.pull_request.html_url ?? '',
      prAuthor: context.payload.pull_request.user?.login ?? 'unknown',
      repoName: `${repo.owner}/${repo.repo}`,
      summary: inputs.summary,
      score: prScore?.score ?? null
    })
  }

  // ── Review Stage ──────────────────────────────────────────────────────────

  const [, review_begin_ids] = await bot.chat(
    prompts.render_review_beginning(inputs),
    {}
  )

  await Promise.all(
    filtered_files_to_review.map(([filename, file_content, file_diff, patches]) =>
      concurrencyLimit(async () => {
        let next_review_ids = review_begin_ids
        const ins = inputs.clone()
        ins.filename = filename

        // Send file content for context
        if (file_content.length > 0) {
          ins.file_content = file_content
          if (
            tokenizer.get_token_count(file_content) <
            options.max_tokens_for_extra_content
          ) {
            try {
              const [resp, ids] = await bot.chat(
                prompts.render_review_file(ins),
                next_review_ids
              )
              if (resp) {
                next_review_ids = ids
                if (!resp.includes('LGTM')) {
                  const tag = `<!-- ai-review-file-${filename} -->`
                  await commenter.comment(
                    `${tag}\nReviewing existing code in: \`${filename}\`\n\n${resp}`,
                    tag,
                    'replace'
                  )
                }
              }
            } catch (e) {
              core.warning(`review file error: ${e}`)
            }
          }
        }

        // Send diff for context
        if (file_diff.length > 0) {
          ins.file_diff = file_diff
          if (
            tokenizer.get_token_count(file_diff) <
            options.max_tokens_for_extra_content
          ) {
            try {
              const [resp, ids] = await bot.chat(
                prompts.render_review_file_diff(ins),
                next_review_ids
              )
              if (resp) next_review_ids = ids
            } catch (e) {
              core.warning(`review diff error: ${e}`)
            }
          }
        }

        // Patch begin
        const [, patch_begin_ids] = await bot.chat(
          prompts.render_review_patch_begin(ins),
          next_review_ids
        )
        next_review_ids = patch_begin_ids

        // Review each patch with severity tagging (Improvement 2)
        for (const [line, patch] of patches) {
          if (!context.payload.pull_request) continue
          core.info(`Reviewing ${filename}:${line}...`)
          ins.patch = patch

          try {
            const chains = await commenter.get_conversation_chains_at_line(
              context.payload.pull_request.number,
              filename,
              line,
              COMMENT_REPLY_TAG
            )
            ins.comment_chain = chains.length > 0 ? chains : 'no previous comments'
          } catch (e) {
            core.warning(`Failed to get comment chains: ${e}`)
          }

          try {
            const [response, patch_ids] = await bot.chat(
              prompts.render_review_patch(ins),
              next_review_ids
            )
            if (!response) continue
            next_review_ids = patch_ids

            const {tagged, severity} = tagWithSeverity(response)

            // Skip LGTM comments unless review_comment_lgtm is enabled
            if (severity === 'lgtm' && !options.review_comment_lgtm) continue

            await commenter.review_comment(
              context.payload.pull_request.number,
              commits[commits.length - 1].sha,
              filename,
              line,
              tagged
            )
          } catch (e: any) {
            core.warning(
              `Failed to post review comment: ${e.message}\nfile: ${filename} line: ${line}`
            )
          }
        }
      })
    )
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function files_to_review_empty(
  files: [string, string, string, [number, string][]][]
): boolean {
  return files.length === 0
}

const split_patch = (patch: string | null | undefined): string[] => {
  if (!patch) return []
  const pattern = /(^@@ -(\d+),(\d+) \+(\d+),(\d+) @@).*$/gm
  const result: string[] = []
  let last = -1
  let match: RegExpExecArray | null
  while ((match = pattern.exec(patch)) !== null) {
    if (last === -1) {
      last = match.index
    } else {
      result.push(patch.substring(last, match.index))
      last = match.index
    }
  }
  if (last !== -1) result.push(patch.substring(last))
  return result
}

const patch_comment_line = (patch: string): number => {
  const match = /(^@@ -(\d+),(\d+) \+(\d+),(\d+) @@)/gm.exec(patch)
  if (match) {
    return parseInt(match[4]) + parseInt(match[5]) - 1
  }
  return -1
}
