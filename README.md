# LIGHTCLAW

**Lightweight multi-agent AI system — fast, secure, local-first.**

LightClaw is a minimal, production-ready AI agent that runs a **Planner → Executor → Validator** pipeline on any task. It works from the CLI, as a REST API server, and through Telegram — with support for 5 LLM providers and no mandatory cloud dependency.

---

## Features

- **Multi-agent pipeline** — every task goes through Planning, Execution, and Validation phases
- **5 LLM providers** — Ollama (local), OpenAI, Claude (Anthropic), Gemini (Google), Qwen (Alibaba)
- **Interactive setup wizard** — `lclaw setup` guides you through provider selection and connection test; no manual `.env` editing required
- **CLI with session memory** — `lclaw chat` maintains multi-turn conversation context
- **REST API server** — `lclaw start` exposes `POST /run` and `GET /health` via Hono
- **Telegram bot integration** — per-user sessions, `/start`, `/help`, `/clear` commands
- **WhatsApp integration** (optional, via Baileys) — same pipeline over WhatsApp
- **Secure tool execution** — whitelist-only URL access (SSRF prevention), path traversal blocking
- **Bilingual UI** — Indonesian and English, selectable during setup
- **Structured logging** — JSON logs to stdout + `data/logs.json`
- **Zero mandatory cloud** — fully functional offline with Ollama

---

## Requirements

- Node.js >= 20
- npm >= 9
- (Optional) [Ollama](https://ollama.com) for local models

---

## Installation

```bash
# Clone the repo
git clone https://github.com/your-username/lightclaw.git
cd lightclaw

# Install dependencies
npm install

# Build
npm run build

# Link globally (makes `lclaw` available as a system command)
npm link
```

After linking, `lclaw` is available anywhere in your terminal.

---

## Quick Start

### 1. Setup

Run the interactive setup wizard once before any other command:

```bash
lclaw setup
```

The wizard walks you through:

1. **Language** — Indonesia or English
2. **AI Provider** — choose one of the five supported providers
3. **API Key / URL** — enter credentials (hidden input, paste supported)
4. **Model** — pick or accept the default model for your provider
5. **Server port** — default `3000`
6. **Connection test** — wizard tests the connection before saving

Configuration is saved to `~/.lightclaw/config.json`. Re-run `lclaw setup` at any time to reconfigure.

### 2. Run a single task

```bash
lclaw run "Summarize the key differences between REST and GraphQL"
```

Resume an existing session:

```bash
lclaw run "Continue from last time" --session <session-id>
```

### 3. Interactive chat mode

```bash
lclaw chat
```

Multi-turn conversation with session memory. Type `exit` or press `Ctrl+C` / `Ctrl+D` to quit.

**Chat keyboard shortcuts:**

| Shortcut | Action |
|---|---|
| `Ctrl+L` | Clear screen |
| `Ctrl+C` / `Ctrl+D` | Exit |
| `↑` / `↓` | Navigate history |
| `Ctrl+A` / `Ctrl+E` | Start / end of line |
| `Ctrl+K` | Delete to end of line |
| `Ctrl+U` | Delete to start of line |
| `Ctrl+V` / `Cmd+V` / `Shift+Ins` | Paste (all platforms) |

### 4. API server

```bash
lclaw start
# or with a custom port:
lclaw start --port 8080
```

---

## REST API

### `POST /run`

Run a task via HTTP.

**Request:**

```json
{
  "task": "What is the capital of France?",
  "sessionId": "optional-session-id"
}
```

**Response (200 success):**

```json
{
  "taskId": "uuid",
  "status": "success",
  "reason": "Paris is the capital of France.",
  "correlationId": "uuid",
  "result": {
    "plan": { ... },
    "executionResult": { ... },
    "validationResult": { ... }
  }
}
```

**Response (500 failed):**

```json
{
  "taskId": "uuid",
  "status": "failed",
  "reason": "...",
  "correlationId": "uuid"
}
```

### `GET /health`

```json
{
  "status": "ok",
  "service": "lightclaw",
  "timestamp": "2025-01-01T00:00:00.000Z"
}
```

### Example with curl

```bash
curl -X POST http://localhost:3000/run \
  -H "Content-Type: application/json" \
  -d '{"task": "Calculate 12 * 37 + 15"}'
```

---

## Supported LLM Providers

| # | Provider | Requires | Default Model |
|---|---|---|---|
| 1 | **Ollama** | Ollama running locally | `llama3` |
| 2 | **OpenAI** | `OPENAI_API_KEY` | `gpt-4o-mini` |
| 3 | **Claude** | `ANTHROPIC_API_KEY` | `claude-sonnet-4-6` |
| 4 | **Gemini** | `GEMINI_API_KEY` | `gemini-2.0-flash` |
| 5 | **Qwen** | `QWEN_API_KEY` (DashScope) | `qwen-turbo` |

All credentials are stored in `~/.lightclaw/config.json` and applied to the environment at startup. You never need to manually edit `.env` files.

### Ollama setup

```bash
# Install Ollama: https://ollama.com
ollama serve
ollama pull llama3
```

Then run `lclaw setup` and choose **Ollama**.

---

## Agent Pipeline

Every task runs through three sequential phases:

```
User Input
    │
    ▼
┌──────────┐
│  Planner │  — Breaks task into ordered steps
└──────────┘
    │
    ▼
┌──────────┐
│ Executor │  — Runs each step using safe tools
└──────────┘
    │
    ▼
┌───────────┐
│ Validator │  — Rule-based + LLM validation of result
└───────────┘
    │
    ▼
 Response
```

### Available Tools (Executor)

| Tool | Description | Security |
|---|---|---|
| `fetch` | HTTP GET/POST to external URLs | HTTPS-only, blocks localhost & private IPs, no open redirects |
| `readFile` | Read a local file | Blocks `..` path traversal |
| `calculate` | Evaluate arithmetic expressions | Regex-only: digits + `+-*/()` — no code injection possible |

---

## Integrations

### Telegram Bot

1. Create a bot via [@BotFather](https://t.me/BotFather) and get the token
2. Add `TELEGRAM_BOT_TOKEN` to your `.env`
3. Run:

```bash
npm run dev:telegram
# or after build:
node dist/integrations/telegram.js
```

**Commands inside the bot:**

| Command | Description |
|---|---|
| `/start` | Welcome message |
| `/help` | Usage instructions |
| `/clear` | Clear your session history |

Any other message is treated as a task and runs through the full pipeline.

### WhatsApp (Experimental)

WhatsApp integration uses [Baileys](https://github.com/WhiskeySockets/Baileys) and requires a separate install:

```bash
npm install @whiskeysockets/baileys
```

```bash
npm run dev:whatsapp
# Scan the QR code that appears in your terminal
```

Set `WA_OWNER_JID` in `.env` to restrict the bot to a specific phone number.

---

## Project Structure

```
lightclaw/
├── src/
│   ├── agents/
│   │   ├── planner.ts       # LLM-based task planning
│   │   ├── executor.ts      # Step-by-step tool execution
│   │   └── validator.ts     # Rule-based + LLM validation
│   ├── api/
│   │   └── server.ts        # Hono REST API (POST /run, GET /health)
│   ├── cli/
│   │   ├── index.ts         # Commander CLI (setup, start, run, chat)
│   │   ├── setup.ts         # Interactive setup wizard
│   │   └── terminal.ts      # ANSI spinner, phase/step display, keybindings
│   ├── core/
│   │   ├── config.ts        # Load/save ~/.lightclaw/config.json
│   │   ├── i18n.ts          # EN/ID translation system
│   │   ├── logger.ts        # Structured JSON logger
│   │   ├── memory.ts        # Short-term (Map) + long-term (JSON file) memory
│   │   ├── orchestrator.ts  # Main pipeline: plan → execute → validate
│   │   └── session.ts       # Multi-turn session store
│   ├── integrations/
│   │   ├── telegram.ts      # grammy Telegram bot
│   │   └── whatsapp.ts      # Baileys WhatsApp bot (optional)
│   ├── llm/
│   │   ├── llmClient.ts     # Provider dispatcher
│   │   └── providers/
│   │       ├── claude.ts    # Anthropic Messages API
│   │       ├── gemini.ts    # Google AI generateContent API
│   │       ├── ollama.ts    # Ollama /api/chat
│   │       ├── openai.ts    # OpenAI Chat Completions
│   │       └── qwen.ts      # DashScope (OpenAI-compat)
│   ├── tools/
│   │   ├── safeExec.ts      # Secure tool dispatcher
│   │   ├── toolRegistry.ts  # Tool descriptions for LLM context
│   │   └── whitelist.ts     # URL/path security validators
│   ├── types/
│   │   └── index.ts         # All domain types (Plan, Step, TaskRequest, …)
│   └── index.ts             # Server entry point
├── data/                    # Runtime data (logs.json, memory.json) — gitignored
├── docs/
│   └── mvp.md               # Project specification
├── package.json
└── tsconfig.json
```

---

## Development

```bash
# Run API server with hot reload
npm run dev

# Run CLI directly (no build needed)
npm run dev:cli -- run "your task here"

# Run Telegram bot with hot reload
npm run dev:telegram

# Type check without emitting
npm run typecheck

# Run unit tests
npm test

# Watch mode tests
npm run test:watch
```

---

## Configuration File

After running `lclaw setup`, a config file is written to `~/.lightclaw/config.json`:

```json
{
  "llm": {
    "provider": "claude",
    "model": "claude-sonnet-4-6",
    "apiKey": "sk-ant-..."
  },
  "server": {
    "port": 3000
  },
  "language": "id"
}
```

This file is loaded automatically every time any `lclaw` command runs.

---

## Security

- **No SSRF** — `fetch` tool only allows HTTPS URLs that are not localhost or private IP ranges (`10.x`, `172.16-31.x`, `192.168.x`, `127.x`)
- **No path traversal** — `readFile` tool rejects any path containing `..`
- **No code injection via calculate** — expression is validated with `/^[\d\s+\-*/().]+$/` before evaluation; no letters means no property or function access
- **No open redirects** — `fetch` sets `redirect: 'manual'`
- **Secrets stored locally** — API keys live in `~/.lightclaw/config.json`, never sent anywhere except the chosen provider's API

---

## Tech Stack

| Layer | Technology |
|---|---|
| Language | TypeScript 5 (strict, ESM) |
| Runtime | Node.js 20+ |
| API framework | [Hono](https://hono.dev) + `@hono/node-server` |
| Schema validation | [Zod](https://zod.dev) |
| CLI framework | [Commander.js](https://github.com/tj/commander.js) |
| Telegram | [grammY](https://grammy.dev) |
| WhatsApp | [Baileys](https://github.com/WhiskeySockets/Baileys) |
| Testing | [Vitest](https://vitest.dev) |

---

## License

MIT
