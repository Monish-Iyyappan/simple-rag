# Folio Lens

Document & multimodal RAG web app built with **React + Vite**, **MongoDB Atlas** (vector + full-text hybrid search), **Google Gemini**, and your choice of two interchangeable backends:

- **Java (`--profile java`, Spring Boot):** Full multimodal RAG — `.txt`, `.md`, `.pdf` (text + embedded images), `.png`/`.jpg` uploads, and multi-image search.
- **Python (`--profile python`, FastAPI):** Lightweight text-only RAG — `.txt`, `.md`, and `.pdf` text; the UI hides image controls automatically via `GET /capabilities`.

Both backends share one MongoDB Atlas database (`rag_db`) and one HTTPS **Caddy** reverse proxy (`80`/`443`), with backend ports kept private inside Docker.

---

## Screenshots

> Shown below running with the **Java backend** (image upload + **Add images** search enabled). When running with the **Python backend**, the layout stays nearly identical — only the image upload/search controls hide automatically.

### Workspace (`Meaning Only` / `Smart Search` + Image Search)
![Folio Lens Workspace](docs/images/workspace.png)

### Login & First-Admin Setup
![Folio Lens Login](docs/images/login.png)

---

## 1. Prerequisites

- **Docker** and **Docker Compose** (v2)
- A **MongoDB Atlas** cluster (allow your server IP in **Atlas → Network Access**)
- A **Google Gemini API key**

---

## 2. Install & Configure

### Step A — Create your `.env` file
Copy [.env.example](.env.example) to `.env` and replace every placeholder with real values:

```powershell
Copy-Item .env.example .env
```

Required variables inside `.env`:
- `MONGODB_URI` — MongoDB Atlas connection string
- `GEMINI_API_KEY` — Gemini API key
- `AUTH_SECRET` — Random secret string (`>= 16` characters) for signing login tokens
- `INVITE_CODE` — One-time setup code used only to create the very first admin
- `DOMAIN` — Keep `localhost` for local testing, or set your domain (e.g. `rag.example.com`) for automatic HTTPS certificates

### Step B — Create MongoDB Atlas Search Indexes
In **MongoDB Atlas → Database `rag_db` → Collection `chunks` → Atlas Search → Create Index (JSON Editor)**, create both indexes defined in [atlas-indexes.json](atlas-indexes.json):
1. **`autoembed_index`** (`vectorSearch`, `768` dimensions, `cosine`, filter on `userId`)
2. **`text_index`** (`search`, `text` as `string`, `userId` as `token`)

---

## 3. Start & Stop

Run **one** backend profile at a time from the repository root:

### Option A — Java backend (text + image search)
```powershell
# Start (build + run in background)
docker compose --profile java up -d --build

# Stop
docker compose --profile java down
```

### Option B — Python backend (text-only retrieval)
```powershell
# Start (build + run in background)
docker compose --profile python up -d --build

# Stop
docker compose --profile python down
```

### Useful checks
```powershell
# Show running containers and confirm only Caddy publishes ports 80/443
docker compose ps

# Follow reverse-proxy or backend logs
docker compose logs -f caddy
```

---

## 4. First-Admin Setup

1. Open **`https://localhost`** (or `https://<DOMAIN>`). *(For `localhost`, accept Caddy's self-signed local HTTPS certificate in your browser.)*
2. Switch to **Sign up**.
3. Enter your chosen username, password, and the **`INVITE_CODE`** from `.env`.
4. While `rag_db.users` has **0 admins**, this creates the **first `admin` account** automatically.
5. Once an admin exists, `INVITE_CODE` stops working — log in as admin and generate 24-hour one-time invite codes inside the app for new users.

---

## 5. Local Development & Evals (Optional)

- **Java (`8080`):** `cd java` → `mvn spring-boot:run`
- **Python (`8000`):** `.\python\.venv\Scripts\python.exe -m uvicorn app:app --app-dir python --port 8000`
- **Frontend (`5173`):** `cd frontend` → `npm install` → `npm run dev`
- **Evaluation suite:** See [evals/README.md](evals/README.md) (all 23 cases are off by default to protect Gemini quota).
