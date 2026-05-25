@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo.
echo ================================================
echo  StocksRUs  --  first-time setup
echo ================================================
echo.

REM ---------- Prereq checks ----------
where node >nul 2>&1
if errorlevel 1 (
  echo [X] Node.js not found in PATH.  Install Node 24 LTS from https://nodejs.org
  goto :fail
)
for /f "tokens=*" %%v in ('node --version') do set NODE_VER=%%v
echo [ok] Node      !NODE_VER!

where npm >nul 2>&1
if errorlevel 1 (
  echo [X] npm not found in PATH.
  goto :fail
)

where python >nul 2>&1
if errorlevel 1 (
  echo [X] Python not found in PATH.  Install Python 3.13 from https://python.org ^(check "Add to PATH"^).
  goto :fail
)
for /f "tokens=*" %%v in ('python --version') do set PY_VER=%%v
echo [ok] Python    !PY_VER!

where ollama >nul 2>&1
if errorlevel 1 (
  echo [!!] Ollama not found in PATH.  Install from https://ollama.com/download/windows
  echo      Continuing anyway -- you can run "ollama pull gemma4:e2b" later.
) else (
  echo [ok] Ollama   found
)

REM ---------- .env files ----------
set NEED_EDIT=0
if not exist "web\.env.local" (
  echo.
  echo [..] Creating web\.env.local from template
  copy /Y ".env.example" "web\.env.local" >nul
  set NEED_EDIT=1
) else (
  echo [ok] web\.env.local  exists
)

if not exist "sidecar\.env" (
  echo [..] Creating sidecar\.env from template
  copy /Y ".env.example" "sidecar\.env" >nul
  set NEED_EDIT=1
) else (
  echo [ok] sidecar\.env    exists
)

REM ---------- Install deps ----------
echo.
echo ---- installing root npm deps (concurrently) ----
call npm install
if errorlevel 1 goto :fail

echo.
echo ---- installing web/ npm deps ----
call npm --prefix web install
if errorlevel 1 goto :fail

echo.
echo ---- installing Python sidecar deps ----
python -m pip install --upgrade pip
python -m pip install -r sidecar\requirements.txt
if errorlevel 1 goto :fail

REM ---------- Ollama models ----------
where ollama >nul 2>&1
if not errorlevel 1 (
  echo.
  echo ---- pulling Ollama models (can take a while the first time) ----
  call ollama pull gemma4:e2b
  if errorlevel 1 (
    echo [!!] gemma4:e2b pull failed.  Run "ollama list" to see what's available
    echo      and update OLLAMA_JUNIOR_MODEL in web\.env.local. gemma2:2b is a fine fallback.
  )
  call ollama pull nomic-embed-text
)

REM ---------- DB push (only if DATABASE_URL looks edited) ----------
echo.
set DB_READY=0
findstr /R /C:"DATABASE_URL=mysql://stocksrus:changeme@" "web\.env.local" >nul 2>&1
if errorlevel 1 set DB_READY=1

if "%NEED_EDIT%"=="1" (
  echo [!!] web\.env.local was just created from the template.
  goto :env_reminder
)

if "%DB_READY%"=="0" (
  echo [!!] DATABASE_URL still has the default password ^("changeme"^). Skipping db:push.
  goto :env_reminder
)

echo ---- pushing Drizzle schema to MariaDB ----
call npm --prefix web run db:push
if errorlevel 1 (
  echo.
  echo [!!] db:push failed. Make sure MariaDB is running and DATABASE_URL is correct,
  echo      then re-run:  npm run db:push
  goto :env_reminder
)

echo.
echo ================================================
echo  SETUP COMPLETE.  Boot the app with:  start.bat
echo ================================================
echo.
pause
goto :eof

:env_reminder
echo.
echo ----------- next steps -----------
echo 1. Edit web\.env.local and sidecar\.env -- fill in:
echo      DATABASE_URL          ^(MariaDB user/pass^)
echo      FINNHUB_API_KEY       https://finnhub.io
echo      OPENROUTER_API_KEY    https://openrouter.ai ^(deposit a few bucks^)
echo      ALPACA_KEY_ID + ALPACA_SECRET_KEY   https://alpaca.markets paper API
echo 2. Make sure MariaDB is running and "stocksrus" DB + user exist
echo    ^(see README.md step 2^)
echo 3. Re-run:  setup.bat   ^(or just:  npm run db:push  then  start.bat^)
echo.
pause
goto :eof

:fail
echo.
echo [X] Setup aborted. Fix the error above and re-run.
echo.
pause
exit /b 1
