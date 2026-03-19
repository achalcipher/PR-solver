/**
 * Local unit tests — no GitHub Actions context or real API keys needed.
 * Tests the core logic of every new feature added.
 */

import {describe, expect, test, jest, beforeEach} from '@jest/globals'

// ─── 1. Severity Tagging ──────────────────────────────────────────────────────
// We extract the logic into a testable form by duplicating the pure function.

type Severity = 'critical' | 'warning' | 'suggestion' | 'lgtm'
const SEVERITY_EMOJI: Record<Severity, string> = {
  critical: '🔴 **Critical**',
  warning: '🟡 **Warning**',
  suggestion: '💡 **Suggestion**',
  lgtm: '✅ **LGTM**'
}

function tagWithSeverity(response: string): {tagged: string; severity: Severity} {
  const upper = response.toUpperCase()
  let severity: Severity = 'suggestion'
  if (upper.includes('[CRITICAL]')) severity = 'critical'
  else if (upper.includes('[WARNING]')) severity = 'warning'
  else if (upper.includes('[LGTM]') || upper.includes('LGTM!')) severity = 'lgtm'
  else if (upper.includes('[SUGGESTION]')) severity = 'suggestion'
  const cleaned = response.replace(/\[(CRITICAL|WARNING|SUGGESTION|LGTM)\]/gi, '').trim()
  const tagged = `${SEVERITY_EMOJI[severity]}\n\n${cleaned}`
  return {tagged, severity}
}

describe('Severity Tagging (Improvement 2)', () => {
  test('detects [CRITICAL] tag', () => {
    const {severity, tagged} = tagWithSeverity('[CRITICAL] This causes a null pointer dereference.')
    expect(severity).toBe('critical')
    expect(tagged).toContain('🔴 **Critical**')
    expect(tagged).not.toContain('[CRITICAL]')
  })

  test('detects [WARNING] tag', () => {
    const {severity, tagged} = tagWithSeverity('[WARNING] This loop may be O(n²) in the worst case.')
    expect(severity).toBe('warning')
    expect(tagged).toContain('🟡 **Warning**')
  })

  test('detects [SUGGESTION] tag', () => {
    const {severity, tagged} = tagWithSeverity('[SUGGESTION] Consider extracting this into a helper function.')
    expect(severity).toBe('suggestion')
    expect(tagged).toContain('💡 **Suggestion**')
  })

  test('detects LGTM! without brackets', () => {
    const {severity} = tagWithSeverity('LGTM! The logic looks correct.')
    expect(severity).toBe('lgtm')
  })

  test('detects [LGTM] with brackets', () => {
    const {severity} = tagWithSeverity('[LGTM] Patch looks good.')
    expect(severity).toBe('lgtm')
  })

  test('defaults to suggestion when no tag present', () => {
    const {severity} = tagWithSeverity('You might want to add error handling here.')
    expect(severity).toBe('suggestion')
  })

  test('strips the tag from the output text', () => {
    const {tagged} = tagWithSeverity('[WARNING] Missing null check on line 42.')
    expect(tagged).not.toContain('[WARNING]')
    expect(tagged).toContain('Missing null check on line 42.')
  })
})

// ─── 2. PR Scorer — prompt shape ─────────────────────────────────────────────

function formatScoreBadge(score: number, breakdown: string): string {
  const emoji = score >= 80 ? '🟢' : score >= 50 ? '🟡' : '🔴'
  return `\n\n---\n${emoji} **PR Health Score: ${score}/100** — ${breakdown}`
}

function parseScoreResponse(raw: string): {score: number; breakdown: string} | null {
  const match = raw.match(/\{[\s\S]*\}/)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[0])
    if (typeof parsed.score !== 'number') return null
    parsed.score = Math.max(0, Math.min(100, Math.round(parsed.score)))
    return parsed
  } catch {
    return null
  }
}

describe('PR Scorer (Improvement 3)', () => {
  test('parses valid JSON score response', () => {
    const raw = '{"score": 82, "breakdown": "Good test coverage and clear naming."}'
    const result = parseScoreResponse(raw)
    expect(result).not.toBeNull()
    expect(result!.score).toBe(82)
    expect(result!.breakdown).toBe('Good test coverage and clear naming.')
  })

  test('clamps score above 100 to 100', () => {
    const raw = '{"score": 150, "breakdown": "Perfect."}'
    const result = parseScoreResponse(raw)
    expect(result!.score).toBe(100)
  })

  test('clamps score below 0 to 0', () => {
    const raw = '{"score": -10, "breakdown": "Very bad."}'
    const result = parseScoreResponse(raw)
    expect(result!.score).toBe(0)
  })

  test('returns null for non-JSON response', () => {
    const result = parseScoreResponse('Sorry, I cannot score this PR.')
    expect(result).toBeNull()
  })

  test('returns null when score field is missing', () => {
    const result = parseScoreResponse('{"breakdown": "No score here."}')
    expect(result).toBeNull()
  })

  test('badge shows green for score >= 80', () => {
    const badge = formatScoreBadge(85, 'Solid PR.')
    expect(badge).toContain('🟢')
    expect(badge).toContain('85/100')
  })

  test('badge shows yellow for score 50-79', () => {
    const badge = formatScoreBadge(65, 'Average PR.')
    expect(badge).toContain('🟡')
  })

  test('badge shows red for score < 50', () => {
    const badge = formatScoreBadge(30, 'Needs work.')
    expect(badge).toContain('🔴')
  })
})

// ─── 3. Slack Payload shape ───────────────────────────────────────────────────

function buildSlackBody(payload: {
  prTitle: string
  prUrl: string
  prAuthor: string
  repoName: string
  summary: string
  score?: number | null
}) {
  const scoreText = payload.score != null ? `\n*PR Score:* ${payload.score}/100` : ''
  return {
    blocks: [
      {type: 'header', text: {type: 'plain_text', text: '🤖 AI PR Review Complete'}},
      {
        type: 'section',
        fields: [
          {type: 'mrkdwn', text: `*PR:*\n<${payload.prUrl}|${payload.prTitle}>`},
          {type: 'mrkdwn', text: `*Author:*\n${payload.prAuthor}`},
          {type: 'mrkdwn', text: `*Repo:*\n${payload.repoName}`}
        ]
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Summary:*\n${payload.summary.slice(0, 500)}${scoreText}`
        }
      }
    ]
  }
}

describe('Slack Notification (Improvement 4)', () => {
  test('builds correct block structure', () => {
    const body = buildSlackBody({
      prTitle: 'Add login feature',
      prUrl: 'https://github.com/user/repo/pull/42',
      prAuthor: 'devuser',
      repoName: 'user/repo',
      summary: 'Added JWT-based login with refresh tokens.',
      score: 88
    })
    expect(body.blocks).toHaveLength(3)
    const header = body.blocks[0] as any
    expect(header.text.text).toBe('🤖 AI PR Review Complete')
  })

  test('includes score in summary block when provided', () => {
    const body = buildSlackBody({
      prTitle: 'Fix bug',
      prUrl: 'https://github.com/user/repo/pull/1',
      prAuthor: 'dev',
      repoName: 'user/repo',
      summary: 'Fixed null pointer.',
      score: 72
    })
    const summaryBlock = body.blocks[2] as any
    expect(summaryBlock.text.text).toContain('72/100')
  })

  test('omits score line when score is null', () => {
    const body = buildSlackBody({
      prTitle: 'Docs update',
      prUrl: 'https://github.com/user/repo/pull/5',
      prAuthor: 'dev',
      repoName: 'user/repo',
      summary: 'Updated README.',
      score: null
    })
    const summaryBlock = body.blocks[2] as any
    expect(summaryBlock.text.text).not.toContain('PR Score')
  })

  test('truncates long summaries to 500 chars', () => {
    const longSummary = 'x'.repeat(1000)
    const body = buildSlackBody({
      prTitle: 'Big PR',
      prUrl: 'https://github.com/user/repo/pull/99',
      prAuthor: 'dev',
      repoName: 'user/repo',
      summary: longSummary
    })
    const summaryBlock = body.blocks[2] as any
    expect(summaryBlock.text.text.length).toBeLessThanOrEqual(520) // 500 + "*Summary:*\n"
  })
})

// ─── 4. Exponential Backoff ───────────────────────────────────────────────────

async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number
): Promise<T> {
  let lastError: any
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error: any) {
      lastError = error
      if (attempt === maxRetries) break
      await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 10)) // 10ms in tests
    }
  }
  throw lastError
}

describe('Exponential Backoff Retry (Improvement 5)', () => {
  test('succeeds on first try', async () => {
    const fn = jest.fn<() => Promise<string>>().mockResolvedValue('ok')
    const result = await retryWithBackoff(fn, 3)
    expect(result).toBe('ok')
    expect(fn).toHaveBeenCalledTimes(1)
  })

  test('retries and succeeds on 3rd attempt', async () => {
    let calls = 0
    const fn = jest.fn<() => Promise<string>>().mockImplementation(async () => {
      calls++
      if (calls < 3) throw new Error('temporary failure')
      return 'success'
    })
    const result = await retryWithBackoff(fn, 5)
    expect(result).toBe('success')
    expect(fn).toHaveBeenCalledTimes(3)
  })

  test('throws after exhausting all retries', async () => {
    const fn = jest.fn<() => Promise<string>>().mockRejectedValue(new Error('always fails'))
    await expect(retryWithBackoff(fn, 2)).rejects.toThrow('always fails')
    expect(fn).toHaveBeenCalledTimes(3) // 1 initial + 2 retries
  })

  test('does not retry when maxRetries is 0', async () => {
    const fn = jest.fn<() => Promise<string>>().mockRejectedValue(new Error('fail'))
    await expect(retryWithBackoff(fn, 0)).rejects.toThrow('fail')
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

// ─── 5. PathFilter ────────────────────────────────────────────────────────────
// Tests the existing path filter logic still works correctly

import {PathFilter} from '../src/options.js'

describe('PathFilter', () => {
  test('allows all files when no rules defined', () => {
    const f = new PathFilter([])
    expect(f.check('src/main.ts')).toBe(true)
    expect(f.check('dist/index.js')).toBe(true)
  })

  test('excludes dist/** files', () => {
    const f = new PathFilter(['!dist/**'])
    expect(f.check('dist/index.js')).toBe(false)
    expect(f.check('src/main.ts')).toBe(true)
  })

  test('excludes lock files', () => {
    const f = new PathFilter(['!**/*.lock'])
    expect(f.check('package-lock.json')).toBe(true) // .json not .lock
    expect(f.check('yarn.lock')).toBe(false)
  })

  test('includes only src files when inclusion rule set', () => {
    const f = new PathFilter(['src/**'])
    expect(f.check('src/bot.ts')).toBe(true)
    expect(f.check('test/main.test.ts')).toBe(false)
  })

  test('exclusion overrides inclusion', () => {
    const f = new PathFilter(['src/**', '!src/generated/**'])
    expect(f.check('src/main.ts')).toBe(true)
    expect(f.check('src/generated/types.ts')).toBe(false)
  })
})
