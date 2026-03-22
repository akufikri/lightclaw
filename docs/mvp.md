# 🐾 LightClaw MVP

LightClaw adalah versi *lightweight* dari OpenClaw yang fokus pada:
- ⚡ **Lightweight & Cepat**
- 🔐 **Secure by Default**
- 🤖 **Multi-agent Sederhana**
- 🧠 **Hybrid AI**
- 🛠️ **Developer Friendly**

---

# 🎯 Scope MVP (JANGAN OVERBUILD)

## Fokus Utama:
- ✅ Single machine (local-first)
- ✅ Multi-agent basic (2–3 agent)
- ✅ Tool execution terbatas (safe)
- ✅ Simple memory (vector + JSON)
- ✅ CLI interface
- ✅ Multi LLM support

## Out of Scope:
- ❌ No distributed system
- ❌ No complex orchestration
- ❌ No fine-tuning model
- ❌ No UI dashboard (sementara)

---

# 🧠 Core Features

## 1. Multi-Agent System
- **Planner**: Memecah (*breakdown*) tugas menjadi langkah-langkah.
- **Executor**: Menjalankan setiap langkah.
- **Validator**: Memvalidasi hasil eksekusi.

**Flow:**
`User` → `Planner` → `Executor` → `Validator` → `Result`

---

## 2. Secure Tool Execution
- **Whitelist Only**: Hanya perintah terdaftar yang diizinkan.
- **No Direct Shell**: Tidak ada akses shell langsung.
- **Sandbox**: Eksekusi di lingkungan terisolasi (*child process*).

---

## 3. Lightweight Memory
- **Short-term**: Penyimpanan *in-memory* (JS Object).
- **Long-term**: Penyimpanan via JSON atau database vektor.

---

## 4. Hybrid AI
- **LLM**: Penalaran (*reasoning*) dan pemahaman bahasa.
- **Rule-based**: Keputusan krusial dan aturan keamanan.

---

## 5. Logging
Pencatatan detail untuk setiap aksi:
- Input / Output
- Reasoning (Logika Agen)
- Tool usage (Eksekusi Alat)

---

# 🏗️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Backend** | Node.js / Bun |
| **Language** | TypeScript |
| **API** | Hono |
| **LLM** | Ollama / OpenAI / Qwen |
| **Memory** | JSON / SQLite |
| **Realtime** | WebSocket |
| **CLI** | Commander |

---

# 📁 Folder Structure

```text
lightclaw/
├── src/
│   ├── agents/
│   ├── core/
│   ├── tools/
│   ├── llm/
│   │   ├── providers/
│   │   │   ├── openai.ts
│   │   │   ├── ollama.ts
│   │   │   └── qwen.ts
│   │   └── llmClient.ts
│   ├── cli/
│   │   └── index.ts
│   ├── integrations/
│   │   ├── telegram.ts
│   │   └── whatsapp.ts
│   └── api/
├── data/
├── .env
└── package.json
```

---

# 🔁 Core Flow

1. **User input**: Menerima permintaan dari pengguna.
2. **Planner**: Menyusun langkah-langkah (*steps*).
3. **Executor**: Menjalankan *tools* sesuai rencana.
4. **Validator**: Validasi hasil akhir.
5. **Memory & Logs**: Simpan konteks dan catatan aktivitas.
6. **Return**: Kembalikan hasil ke pengguna.

---

# 🔐 Security Design

| Type | Description |
| :--- | :--- |
| **Allowed** | API requests, Read file (readonly), Simple calculations |
| **Forbidden** | Delete file, Arbitrary shell commands, Unknown execution |

---

# 🪜 Development Roadmap

### ✅ PHASE 1 — CLI BASIC (WAJIB)
- **Command**: `lightclaw run "task kamu"`
- **Fitur**: Run task, print result, basic logging.

### ✅ PHASE 2 — INTERACTIVE CLI
- **Command**: `lightclaw chat`
- **Fitur**: Chat mode, session memory, multi-turn conversation.

### ✅ PHASE 3 — MULTI LLM SUPPORT
- **Support**: OpenAI, Ollama, Qwen (Alibaba).
- **Environment**: `LLM_PROVIDER`, `OPENAI_API_KEY`, `QWEN_API_KEY`.

### ✅ PHASE 4 — TERMINAL VISUALIZATION
- **Visualisasi**:
  - `[Planner] thinking...`
  - `[Executor] executing step 1...`
  - `[Validator] approved ✅`

### ✅ PHASE 5 — TELEGRAM INTEGRATION
- **Flow**: `User` → `Telegram` → `LightClaw` → `Response`
- **Fitur**: Kirim tugas via chat, auto-reply hasil.

### ✅ PHASE 6 — WHATSAPP INTEGRATION
- **Opsi**: Baileys (recommended), WhatsApp Business API (future).

---

# 🧩 System Enhancement

1. **Session System**:
   - `sessionId` untuk melacak percakapan.
   - Conversation history untuk konteks.
2. **Task Queue (Simple)**:
   - Menangani beberapa permintaan secara bergantian.
3. **Tool Permission Layer**:
   - Validasi eksplicit sebelum menjalankan perintah.

---

# 🧪 Testing
- Simple task execution.
- Multi-step reasoning.
- Invalid task handling.
- Tool execution failure.

---

# 🚀 Future Upgrade
- 🐳 Docker sandbox
- 📊 UI dashboard (game style)
- ⚡ Multi-agent parallel execution
- 🧠 Learning system
- 📈 Trading agent

---

# ⚡ Success Criteria
- ✅ Bisa berjalan lancar via CLI.
- ✅ Mendukung berbagai model LLM.
- ✅ Dapat diakses melalui Telegram.
- ✅ Aman (tanpa eksekusi perintah berbahaya).
- ✅ Mendukung penalaran multi-langkah (*multi-step reasoning*).

---

# 💡 Philosophy
> **"Simple, Fast, Safe — baru Smart"**

- **Performance** > Intelligence
- **Safety** > Capability
- **Simplicity** > Complexity

---

# 🔥 Vision
LightClaw bukan sekadar AI agent, melainkan **AI Operating System** yang ringan dan praktis (*Lightweight & Practical*).

---

# 🧠 Next Steps
1. Build CLI Core.
2. Tambah dukungan Multi LLM.
3. Integrasi Telegram.
4. Integrasi WhatsApp.
5. Kembangkan UI dashboard.