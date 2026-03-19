import * as core from '@actions/core'
import {Bot} from './bot.js'
import {Inputs} from './options.js'

export interface PRScore {
  score: number
  breakdown: string
}

/**
 * Asks the AI to score the PR from 0-100 based on the summary and diffs.
 * Returns null if scoring fails or is disabled.
 */
export async function scorePR(
  bot: Bot,
  inputs: Inputs
): Promise<PRScore | null> {
  const prompt = `Based on the following pull request summary, score this PR from 0 to 100.

PR Title: ${inputs.title}
PR Description: ${inputs.description}
AI Summary:
${inputs.summary}

Scoring criteria:
- Code quality and clarity (25 pts)
- Test coverage mentioned or added (20 pts)
- Complexity and size appropriateness (20 pts)
- Documentation and comments (15 pts)
- Error handling (10 pts)
- Security considerations (10 pts)

Respond ONLY in this exact JSON format (no markdown, no extra text):
{"score": <number>, "breakdown": "<one sentence explanation>"}`

  try {
    const [response] = await bot.chat(prompt, {})
    // Extract JSON from response
    const match = response.match(/\{[\s\S]*\}/)
    if (!match) {
      core.warning('PR scorer: could not parse JSON from AI response')
      return null
    }
    const parsed = JSON.parse(match[0]) as PRScore
    if (typeof parsed.score !== 'number') return null
    // Clamp to 0-100
    parsed.score = Math.max(0, Math.min(100, Math.round(parsed.score)))
    core.info(`PR Score: ${parsed.score}/100 — ${parsed.breakdown}`)
    return parsed
  } catch (e: any) {
    core.warning(`PR scorer failed: ${e.message}`)
    return null
  }
}

/**
 * Formats the score as a markdown badge line for PR comments.
 */
export function formatScoreBadge(score: PRScore): string {
  const emoji =
    score.score >= 80 ? '🟢' : score.score >= 50 ? '🟡' : '🔴'
  return `\n\n---\n${emoji} **PR Health Score: ${score.score}/100** — ${score.breakdown}`
}
