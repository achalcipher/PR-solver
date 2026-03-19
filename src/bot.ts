import * as core from '@actions/core'
import {AIClient, Message, createAIClient} from './ai-client.js'
import {Options} from './options.js'
import {retryWithBackoff} from './utils.js'

// Ids kept for API compatibility with existing callers
export type Ids = {
  parentMessageId?: string
  conversationId?: string
  // internal: full conversation history keyed by a session id
  _history?: Message[]
}

export class Bot {
  private client: AIClient
  private options: Options
  private systemMessage: string

  constructor(options: Options) {
    this.options = options
    this.systemMessage = options.system_message
    this.client = createAIClient(
      options.ai_provider,
      options.openai_model,
      options.openai_model_temperature
    )
  }

  /**
   * Send a message, maintaining conversation history via ids._history.
   * Returns [responseText, updatedIds].
   */
  chat = async (message: string, ids: Ids): Promise<[string, Ids]> => {
    try {
      return await this.chat_(message, ids)
    } catch (e: any) {
      core.warning(`Failed to chat: ${e}, backtrace: ${e.stack}`)
      return ['', ids]
    }
  }

  private chat_ = async (
    message: string,
    ids: Ids
  ): Promise<[string, Ids]> => {
    if (!message) return ['', ids]

    // Build conversation history
    const history: Message[] = ids._history
      ? [...ids._history]
      : [{role: 'system', content: this.systemMessage}]

    history.push({role: 'user', content: message})

    if (this.options.debug) {
      core.info(`[bot] sending to AI (${history.length} messages in history)`)
      core.info(`[bot] last message: ${message.slice(0, 200)}`)
    }

    const start = Date.now()

    const response = await retryWithBackoff(
      () => this.client.chat(history, this.options.openai_timeout_ms),
      this.options.openai_retries
    )

    core.info(`[bot] AI response time: ${Date.now() - start}ms`)

    let text = response.text ?? ''
    if (text.startsWith('with ')) text = text.substring(5)

    if (this.options.debug) {
      core.info(`[bot] AI response: ${text.slice(0, 300)}`)
    }

    // Append assistant reply to history
    history.push({role: 'assistant', content: text})

    const newIds: Ids = {
      parentMessageId: response.id,
      _history: history
    }

    return [text, newIds]
  }
}
