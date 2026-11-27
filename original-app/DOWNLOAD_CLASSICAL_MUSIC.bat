@echo off
chcp 65001 >nul
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0_runtime\download-classical-music.ps1"
echo.
pause
exit /b %errorlevel%
