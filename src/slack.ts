import * as core from '@actions/core'

export interface SlackPayload {
  prTitle: string
  prUrl: string
  prAuthor: string
  repoName: string
  summary: string
  score?: number | null
}

/**
 * Posts a formatted message to a Slack webhook.
 * Silently skips if no webhook URL is configured.
 */
export async function notifySlack(
  webhookUrl: string,
  payload: SlackPayload
): Promise<void> {
  if (!webhookUrl) return

  const scoreText =
    payload.score != null ? `\n*PR Score:* ${payload.score}/100` : ''

  const body = {
    blocks: [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '🤖 AI PR Review Complete'
        }
      },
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

  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body)
    })
    if (!res.ok) {
      core.warning(`Slack notification failed: ${res.status} ${await res.text()}`)
    } else {
      core.info('Slack notification sent successfully')
    }
  } catch (e: any) {
    core.warning(`Failed to send Slack notification: ${e.message}`)
  }
}
