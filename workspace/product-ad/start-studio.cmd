@echo off
rem Runs Product Ad Studio on http://localhost:5190 on its own, outside Claude.
rem It restarts by itself if it crashes. Close this window to stop it.
title Product Ad Studio (close to stop)
cd /d "%~dp0"
:loop
node web\server.mjs
echo.
echo Server stopped (exit %errorlevel%). Restarting in 5 seconds... close this window to stop.
timeout /t 5 /nobreak >nul
goto loop
