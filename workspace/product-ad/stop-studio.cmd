@echo off
rem Stops the hidden Product Ad Studio (the loop and the server).
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'studio-loop.cmd' -or ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'web\server.mjs') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Product Ad Studio stopped.
