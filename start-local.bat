@echo off
title Trinetra Launcher
echo Starting Trinetra Backend (port 8000) and Frontend (port 5173)...

start "Trinetra Backend (FastAPI)" cmd /k "cd /d %~dp0backend && .venv\Scripts\activate && uvicorn app.main:app --reload --host 0.0.0.0 --port 8000"
timeout /t 2 /nobreak > nul
start "Trinetra Frontend (Vite)" cmd /k "cd /d %~dp0frontend && npm run dev"

echo.
echo Open http://localhost:5173 in your browser.
echo Swagger API docs: http://localhost:8000/docs
