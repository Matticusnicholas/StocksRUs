@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

REM ============================================================
REM  StocksRUs  --  start.bat
REM  Fully autonomous: checks Ollama, starts it if needed,
REM  pulls models, syncs DB schema, boots web + sidecar.
REM ============================================================

REM ---------- Sanity ----------
if not exist "web\.env.local" (
  echo [X] web\.env.local is missing.  Run setup.bat first.
  goto :pause_and_exit
)
if not exist "sidecar\.env" (
  echo [X] sidecar\.env is missing.  Run setup.bat first.
  goto :pause_and_exit
)
if not exist "node_modules\concurrently" (
  echo [X] root deps not installed.  Run setup.bat first.
  goto :pause_and_exit
)
if not exist "web\node_modules" (
  echo [X] web\node_modules missing.  Run setup.bat first.
  goto :pause_and_exit
)

REM ---------- Ollama: check / start / wait ----------
where ollama >nul 2>&1
if errorlevel 1 (
  echo [X] Ollama is not installed or not in PATH.
  echo     Download: https://ollama.com/download/windows
  goto :pause_and_exit
)

call :is_ollama_up
if "!OLLAMA_UP!"=="1" (
  echo [ok] Ollama already running.
) else (
  echo ---- starting Ollama in a background window ----
  start "Ollama" /MIN cmd /c "ollama serve"

  REM Poll up to ~30s for the API to come up
  set /a tries=0
  :wait_ollama
  set /a tries+=1
  timeout /t 2 /nobreak >nul
  call :is_ollama_up
  if "!OLLAMA_UP!"=="1" goto :ollama_ready
  if !tries! GEQ 15 (
    echo [X] Ollama did not become reachable on http://localhost:11434 after 30s.
    echo     Open the Ollama desktop app from the Start menu, then re-run start.bat.
    goto :pause_and_exit
  )
  goto :wait_ollama
  :ollama_ready
  echo [ok] Ollama is up.
)

REM ---------- Pull required models if missing ----------
call :ensure_model gemma4:e2b
if errorlevel 1 goto :pause_and_exit
call :ensure_model nomic-embed-text
if errorlevel 1 goto :pause_and_exit

REM ---------- Drizzle schema sync ----------
REM Delegated to a small Node script — avoids the multiple layers of batch /
REM PowerShell / mysql.exe quoting that were breaking credential extraction.
echo ---- ensuring DB schema is in place ----
pushd web
call node --env-file=.env.local scripts\ensure-schema.mjs
set "SCHEMA_RC=!ERRORLEVEL!"
popd
if not "!SCHEMA_RC!"=="0" (
  echo [!!] Schema check failed with exit code !SCHEMA_RC!. See message above.
  goto :pause_and_exit
)
echo.

echo ================================================
echo  StocksRUs is booting...
echo    web      http://localhost:3000
echo    sidecar  http://localhost:8001
echo  Press Ctrl+C to stop both.
echo ================================================
echo.

set /a CRASH_COUNT=0
:run_loop
call npm run dev
set /a CRASH_COUNT+=1
if !CRASH_COUNT! GEQ 3 (
  echo.
  echo ================================================
  echo  [X] StocksRUs crashed 3 times. Giving up.
  echo      Check the logs above for the root cause.
  echo ================================================
  goto :pause_and_exit
)
echo.
echo ================================================
echo  [!!] StocksRUs exited unexpectedly.
echo       Restarting in 10 seconds... (attempt !CRASH_COUNT!/3)
echo ================================================
timeout /t 10 /nobreak >nul
goto :run_loop

REM ============================================================
REM  Subroutines
REM ============================================================

:is_ollama_up
set OLLAMA_UP=0
curl -s -f -o nul --max-time 2 http://localhost:11434/api/tags 2>nul
if not errorlevel 1 set OLLAMA_UP=1
exit /b 0

:ensure_model
REM %~1 = model tag e.g. gemma4:e2b
set MODEL=%~1
echo ---- checking Ollama model: !MODEL! ----
curl -s --max-time 3 http://localhost:11434/api/tags | findstr /C:"\"!MODEL!\"" >nul 2>&1
if not errorlevel 1 (
  echo [ok] !MODEL! already pulled.
  exit /b 0
)
echo [..] !MODEL! not found locally. Pulling now (this can take a few minutes the first time)...
call ollama pull !MODEL!
if errorlevel 1 (
  echo [X] Failed to pull !MODEL!.  Run "ollama list" to see what's available
  echo     and update OLLAMA_JUNIOR_MODEL in web\.env.local if needed.
  exit /b 1
)
echo [ok] !MODEL! pulled.
exit /b 0

:pause_and_exit
echo.
pause
endlocal
