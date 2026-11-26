# Trinetra (Scam Shield+)

**Calm, Real-Time AI Voice Deepfake, Speaker Impersonation & Cyber-Scam Triage** powered by **DetectifAI (Aletheia + Eidos)**, **FastAPI**, **React 19 + Vite + Tailwind CSS v4**, and **Manifest V3 Chrome Extensions**.

---

## Architecture

```text
+-----------------------------------+        +----------------------------------+
|  Trinetra Web PWA (React + Vite)  |        |  Chrome Extensions (MV3)         |
|  - Mic + 12s ring + waveform      |        |  - chrome-extension-ambient:     |
|  - Upload + 1-Tap Demo Samples    |        |    Floating Orb + 12s Rolling    |
|  - Eidos Trusted Family Voices    |        |  - chrome-extension: Tab Bot     |
+-----------------+-----------------+        +----------------+-----------------+
                  |  /api (Vite Proxy / Same-Origin)          |
                  v                                           v
+-------------------------------------------------------------------------------+
|                     FastAPI Backend (backend/app/main.py)                     |
|  - Validation (>4s..300s, SHA-256) + Sliding-Window Rate Limiter              |
|  - Coercion & Indian Scam Pattern Engine (Digital Arrest, UPI, Secrecy)       |
|  - Risk Fusion -> Likely Genuine / Suspicious / Inconclusive + Risk Factors   |
|  - 1-Page Evidence PDF (fpdf2, Helpline 1930) + Live Session Stats (/stats)   |
+---------------------+-------------------------------+-------------------------+
                      |                               |
                      v                               v
     +--------------------------------+      +-------------------+
     | DetectifAI Platform API        |      | ntfy.sh Alerts    |
     | - Aletheia (/v1/deepfake/detect|      | High-risk family  |
     | - Eidos (/v1/speakers/enroll   |      | phone check-in    |
     |          & /v1/speakers/verify)|      +-------------------+
     +--------------------------------+
```

---

## Key Features

- **Calm Panic-Breaker Triage:** Replaces scary raw probabilities with **Likely Genuine**, **Suspicious / Needs Verification**, or **Inconclusive**, paired with a **3-Step Panic Breaker** (*Stop transfers → Ask family safe word → Call saved number*) and one-tap **Dial `1930`** / `cybercrime.gov.in`.
- **1-Tap Judge Demo Samples (`GET /api/demo-samples` & `POST /api/analyze-sample/{sample_id}`):** Bundled WAV test clips (`short_clip_2s.wav`, `clean_speech_12s.wav`, `synthetic_pattern_12s.wav`) allow testing every verdict state in one tap with no file required.
- **Forensic & Judge Inspector:** Expandable drawer housing plain-English `risk_factors`, interactive **Audio Forensics Timeline** with segment scrubbing, SHA-256 integrity hash, live `GET /api/stats` telemetry, `POST /api/feedback`, and **1-Page Evidence PDF** download.
- **Trusted Family Voice (Eidos):** Optional enrollment & speaker matching (`Appa`, `Amma`, etc.) persisted in `localStorage`.
- **Trinetra Ambient Extension (`chrome-extension-ambient/`):** Draggable Siri/Alexa-style Shadow DOM orb for Google Meet, Zoom Web, Microsoft Teams, or any Chrome tab (starts **`OFF`** by default until toggled **`ON`**).

---

## Honest Limitations

- **A score is evidence, not 100% proof.** Heavy telecom compression, background noise, or clips `<= 4s` reduce confidence and are intentionally flagged as **`Inconclusive`**.
- **Voice authenticity vs. caller identity:** Aletheia detects synthetic/cloned speech, while Eidos checks speaker identity. A real human stranger still triggers `No Match` if Eidos is enabled, even when Aletheia says `REAL`.
- **Coercion checks:** Spoken coercion detection requires a transcript (entered manually, live browser SpeechRecognition, or filename cues); raw audio alone cannot verify spoken words without transcription.

---

## 3-Step Quickstart (Windows)

1. **Configure API key:** Copy `backend\.env.example` to `backend\.env` and add your `DETECTIF_API_KEY` (and optional `NTFY_TOPIC`).
2. **Start Backend & Frontend:** Double-click **`start-local.bat`** (or run `uvicorn app.main:app --reload --port 8000` in `backend/` and `npm run dev` in `frontend/`).
3. **Open & Test:** Visit **`http://localhost:5173`** and click any **Try Judge Demo Samples** pill or record 12 seconds from your microphone.

---

## Cloud & Docker Deployment

- **Unified Docker:** `docker compose up --build -d` (serves both built React SPA and FastAPI at `http://localhost:8000`).
- **Render 1-Click:** Connect GitHub repo with [render.yaml](file:///d:/projects/scam-shield/render.yaml).
- **Package Extensions:** Run `.\scripts\package-extensions.ps1` in PowerShell to generate `.zip` bundles in `release/`.
