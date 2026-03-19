import * as core from '@actions/core'
import {Bot} from './bot.js'
import {Options, Prompts} from './options.js'
import {handleReviewComment} from './review-comment.js'
import {codeReview} from './review.js'

async function run(): Promise<void> {
  const options: Options = new Options(
    core.getBooleanInput('debug'),
    core.getInput('max_files'),
    core.getBooleanInput('review_comment_lgtm'),
    core.getMultilineInput('path_filters'),
    core.getInput('system_message'),
    core.getInput('openai_model'),
    core.getInput('openai_model_temperature'),
    core.getInput('openai_retries'),
    core.getInput('openai_timeout_ms'),
    core.getInput('openai_concurrency_limit'),
    core.getInput('ai_provider') || 'openai',
    process.env.SLACK_WEBHOOK_URL ?? '',
    core.getBooleanInput('pr_score_enabled')
  )

  const prompts: Prompts = new Prompts(
    core.getInput('review_beginning'),
    core.getInput('review_file'),
    core.getInput('review_file_diff'),
    core.getInput('review_patch_begin'),
    core.getInput('review_patch'),
    core.getInput('summarize_beginning'),
    core.getInput('summarize_file_diff'),
    core.getInput('summarize'),
    core.getInput('summarize_release_notes'),
    core.getInput('comment_beginning'),
    core.getInput('comment_file'),
    core.getInput('comment_file_diff'),
    core.getInput('comment')
  )

  let bot: Bot | null = null
  try {
    bot = new Bot(options)
  } catch (e: any) {
    core.warning(
      `Skipped: failed to create bot — check your API key: ${e.message}`
    )
    return
  }

  try {
    if (
      process.env.GITHUB_EVENT_NAME === 'pull_request' ||
      process.env.GITHUB_EVENT_NAME === 'pull_request_target'
    ) {
      await codeReview(bot, options, prompts)
    } else if (
      process.env.GITHUB_EVENT_NAME === 'pull_request_review_comment'
    ) {
      await handleReviewComment(bot, options, prompts)
    } else {
      core.warning('Skipped: this action only works on pull_request events')
    }
  } catch (e: any) {
    core.setFailed(`Failed to run: ${e.message}\n${e.stack}`)
  }
}

process
  .on('unhandledRejection', (reason, p) => {
    core.warning(`Unhandled Rejection at Promise: ${reason}, promise is ${p}`)
  })
  .on('uncaughtException', (e: any) => {
    core.warning(`Uncaught Exception: ${e}, backtrace: ${e.stack}`)
  })

await run()
