import * as core from '@actions/core'

/**
 * Retry a function with exponential backoff.
 * Waits 1s, 2s, 4s, 8s... between attempts.
 */
export const retryWithBackoff = async <T>(
  fn: () => Promise<T>,
  maxRetries: number
): Promise<T> => {
  let lastError: any
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn()
    } catch (error: any) {
      lastError = error
      if (attempt === maxRetries) break
      const waitMs = Math.pow(2, attempt) * 1000
      core.warning(
        `Attempt ${attempt + 1} failed: ${error.message}. Retrying in ${waitMs}ms...`
      )
      await new Promise(resolve => setTimeout(resolve, waitMs))
    }
  }
  throw lastError
}

// Legacy alias kept for any remaining callers
export const retry = async (
  fn: Function,
  args: any[],
  times: number
): Promise<any> => retryWithBackoff(() => fn(...args), times)
