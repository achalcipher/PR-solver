# AI PR Reviewer & Summarizer

An AI-powered GitHub Action that automatically reviews pull requests, posts inline comments with severity tags, scores PR health, and sends Slack notifications.

Built on top of the original [openai-pr-reviewer](https://github.com/x86nick/openai-pr-reviewer) concept, redesigned with the following improvements:

## What's New

### 1. Multi-Provider AI Support
Switch between OpenAI and Anthropic Claude by setting `ai_provider: anthropic` in your workflow. The AI client is abstracted behind a clean interface — adding new providers is straightforward.

### 2. Severity-Tagged Review Comments
Every inline review comment is now prefixed with a severity label:
- 🔴 **Critical** — bugs, security issues, breaking changes
- 🟡 **Warning** — code smells, performance issues, risky patterns
- 💡 **Suggestion** — improvements, style, best practices
- ✅ **LGTM** — patch looks good

### 3. PR Health Score
When `pr_score_enabled: true`, the bot scores the PR from 0–100 based on code quality, test coverage, complexity, documentation, error handling, and security. The score appears in the summary comment with a color-coded badge.

### 4. Slack Notifications
Set `SLACK_WEBHOOK_URL` as a GitHub secret and the bot will post a formatted summary to your Slack channel after every review, including the PR link, author, summary, and score.

### 5. Exponential Backoff Retry
API retries now use exponential backoff (1s → 2s → 4s → 8s...) instead of immediate retries, reducing rate-limit errors under load.

---

## Usage

Add this file to your repo at `.github/workflows/ai-review.yml`:

```yaml
name: AI Code Review

permissions:
  contents: read
  pull-requests: write

on:
  pull_request:
  pull_request_review_comment:
    types: [created]

concurrency:
  group: ${{ github.repository }}-${{ github.event.number || github.head_ref || github.sha }}-${{ github.workflow }}
  cancel-in-progress: ${{ github.event_name != 'pull_request_review_comment' }}

jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: YOUR_GITHUB_USERNAME/ai-pr-reviewer@main
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
        with:
          debug: false
          ai_provider: openai
          openai_model: gpt-4o-mini
          pr_score_enabled: true
          review_comment_lgtm: false
```

## Secrets Required

| Secret | Required | Description |
|--------|----------|-------------|
| `GITHUB_TOKEN` | Yes | Auto-provided by GitHub Actions |
| `OPENAI_API_KEY` | If using OpenAI | Get from [platform.openai.com](https://platform.openai.com) |
| `ANTHROPIC_API_KEY` | If using Anthropic | Get from [console.anthropic.com](https://console.anthropic.com) |
| `SLACK_WEBHOOK_URL` | Optional | Incoming webhook URL from Slack |

## Configuration Inputs

| Input | Default | Description |
|-------|---------|-------------|
| `ai_provider` | `openai` | `openai` or `anthropic` |
| `openai_model` | `gpt-4o-mini` | Model name |
| `openai_model_temperature` | `0.0` | Response randomness |
| `openai_retries` | `5` | Max retries with exponential backoff |
| `openai_concurrency_limit` | `4` | Max parallel API calls |
| `pr_score_enabled` | `false` | Enable PR health score |
| `review_comment_lgtm` | `false` | Post comments even when LGTM |
| `max_files` | `60` | Max files to review (0 = unlimited) |
| `debug` | `false` | Log AI messages in CI output |

## Conversation with the Bot

Reply to any review comment or mention `@openai` at the start of a comment to continue the conversation with full diff context.

## Building

```bash
npm install
npm run build
npm run package
```

The bundled output goes to `dist/index.js`.

## License

MIT
