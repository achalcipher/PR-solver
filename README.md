# PR-Solver 🤖

An AI-powered GitHub Action that automatically reviews pull requests, tags issues by severity, scores PR health, and sends Slack notifications.

Supports **OpenAI GPT** and **Anthropic Claude** out of the box.

---

## What it does

When someone opens a pull request in your repo, PR-Solver:

- Reads every changed file and diff
- Posts a high-level **summary comment** on the PR
- Leaves **inline review comments** on specific lines, each tagged with a severity level
- Generates **release notes** and updates the PR description automatically
- Gives the PR a **health score from 0 to 100**
- Sends a **Slack notification** with the summary and score

---

## Severity Tags

Every inline comment is labeled so you know exactly how serious it is:

| Tag | Meaning |
|-----|---------|
| 🔴 **Critical** | Bug, security issue, or breaking change |
| 🟡 **Warning** | Code smell, performance issue, or risky pattern |
| 💡 **Suggestion** | Improvement, style, or best practice |
| ✅ **LGTM** | Patch looks correct |

---

## PR Health Score

After reviewing, the bot scores the PR from **0 to 100** based on:

- Code quality and clarity
- Test coverage
- Complexity and size
- Documentation and comments
- Error handling
- Security considerations

The score appears in the summary comment with a color badge:
- 🟢 80–100 — Great PR
- 🟡 50–79 — Needs some work
- 🔴 0–49 — Significant issues found

---

## Setup

### Step 1 — Add this action to your repo

Create `.github/workflows/pr-solver.yml` in any repo you want reviewed:

```yaml
name: PR-Solver Code Review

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
      - uses: achalcipher/PR-solver@master
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
        with:
          ai_provider: openai
          openai_model: gpt-4o-mini
          pr_score_enabled: true
          review_comment_lgtm: false
```

### Step 2 — Add your secrets

Go to your repo → **Settings → Secrets and variables → Actions**

| Secret | Required | Where to get it |
|--------|----------|-----------------|
| `OPENAI_API_KEY` | Yes (if using OpenAI) | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) |
| `ANTHROPIC_API_KEY` | Yes (if using Anthropic) | [console.anthropic.com](https://console.anthropic.com) |
| `SLACK_WEBHOOK_URL` | Optional | Slack App → Incoming Webhooks |

### Step 3 — Open a pull request

That's it. Open any PR and the bot will review it automatically within ~30 seconds.

---

## Configuration

All inputs are optional with sensible defaults.

| Input | Default | Description |
|-------|---------|-------------|
| `ai_provider` | `openai` | `openai` or `anthropic` |
| `openai_model` | `gpt-4o-mini` | Any model name supported by your provider |
| `openai_model_temperature` | `0.0` | Response randomness (0 = deterministic) |
| `openai_retries` | `5` | Max retries with exponential backoff |
| `openai_timeout_ms` | `60000` | API call timeout in milliseconds |
| `openai_concurrency_limit` | `4` | Max parallel API calls |
| `pr_score_enabled` | `false` | Show PR health score in summary |
| `review_comment_lgtm` | `false` | Post comments even when patch is LGTM |
| `max_files` | `60` | Max files to review (0 = no limit) |
| `debug` | `false` | Log AI messages in CI output |

---

## Using Anthropic Claude instead of OpenAI

```yaml
- uses: achalcipher/PR-solver@master
  env:
    GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
  with:
    ai_provider: anthropic
    openai_model: claude-3-5-sonnet-20241022
    pr_score_enabled: true
```

---

## Talking to the bot

You can reply to any review comment the bot leaves, or mention `@openai` at the start of any comment on the PR to start a conversation. The bot will respond with full context of the diff.

Example:
```
@openai Can you suggest a better way to handle this error?
```

---

## Files ignored by default

These file types are skipped automatically to avoid noise:

- `dist/**`, `**/vendor/**`, `**/gen/**`
- `*.lock`, `*.json`, `*.yaml`, `*.yml`
- `*.md5sum`, `*.svg`, `*.png`

You can override this with the `path_filters` input.

---

## Building locally

```bash
npm install
npm run build      # compiles TypeScript
npm run package    # bundles into dist/index.js
npm test           # runs unit tests
```

---

## Tech Stack

- TypeScript
- GitHub Actions (`@actions/core`, `@actions/github`)
- OpenAI Chat Completions API (native `fetch`, no SDK dependency)
- Anthropic Messages API
- Octokit for GitHub API calls
- `p-limit` for concurrency control
- `tiktoken` for token counting

---

## License

MIT
