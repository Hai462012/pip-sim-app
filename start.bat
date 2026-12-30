@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Can cai Node.js 18 tro len tu https://nodejs.org
  pause
  exit /b 1
)
start "" http://localhost:5173
node serve.mjs
pause
