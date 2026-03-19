import './fetch-polyfill.js'
import * as core from '@actions/core'

// ─── Shared types ────────────────────────────────────────────────────────────

export interface Message {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface AIResponse {
  text: string
  id?: string
}

// ─── Provider interface ───────────────────────────────────────────────────────

export interface AIClient {
  chat(messages: Message[], timeoutMs?: number): Promise<AIResponse>
}

// ─── OpenAI implementation ────────────────────────────────────────────────────

export class OpenAIClient implements AIClient {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly temperature: number
  ) {}

  async chat(messages: Message[], timeoutMs = 60000): Promise<AIResponse> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: this.model,
          messages,
          temperature: this.temperature
        }),
        signal: controller.signal
      })

      if (!res.ok) {
        const err = await res.text()
        throw new Error(`OpenAI API error ${res.status}: ${err}`)
      }

      const data: any = await res.json()
      return {
        text: data.choices[0].message.content ?? '',
        id: data.id
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

// ─── Anthropic (Claude) implementation ───────────────────────────────────────

export class AnthropicClient implements AIClient {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly temperature: number
  ) {}

  async chat(messages: Message[], timeoutMs = 60000): Promise<AIResponse> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    // Anthropic separates system message from the messages array
    const systemMsg = messages.find(m => m.role === 'system')?.content ?? ''
    const userMessages = messages.filter(m => m.role !== 'system')

    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: 4096,
          temperature: this.temperature,
          system: systemMsg,
          messages: userMessages.map(m => ({role: m.role, content: m.content}))
        }),
        signal: controller.signal
      })

      if (!res.ok) {
        const err = await res.text()
        throw new Error(`Anthropic API error ${res.status}: ${err}`)
      }

      const data: any = await res.json()
      return {
        text: data.content[0]?.text ?? '',
        id: data.id
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

// ─── Factory ──────────────────────────────────────────────────────────────────

export function createAIClient(
  provider: string,
  model: string,
  temperature: number
): AIClient {
  if (provider === 'anthropic') {
    const key = process.env.ANTHROPIC_API_KEY
    if (!key) throw new Error('ANTHROPIC_API_KEY environment variable is not set')
    core.info(`Using Anthropic provider with model: ${model}`)
    return new AnthropicClient(key, model, temperature)
  }

  // default: openai
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error('OPENAI_API_KEY environment variable is not set')
  core.info(`Using OpenAI provider with model: ${model}`)
  return new OpenAIClient(key, model, temperature)
}
