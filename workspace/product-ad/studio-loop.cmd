@echo off
rem Runs Product Ad Studio hidden (started by start-studio-hidden.vbs). Output goes to web\studio.log.
rem It restarts by itself if it crashes. Stop it with stop-studio.cmd.
cd /d "%~dp0"
:loop
echo [%date% %time%] starting >> web\studio.log
node web\server.mjs >> web\studio.log 2>&1
echo [%date% %time%] server stopped (exit %errorlevel%), restarting in 5 seconds >> web\studio.log
timeout /t 5 /nobreak >nul
goto loop
