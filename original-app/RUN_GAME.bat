@echo off
setlocal
cd /d "%~dp0"
title Magia TCG

if not exist "%~dp0index.html" (
  echo ERROR: index.html was not found.
  echo Extract the entire ZIP before running this file.
  pause
  exit /b 1
)

if not exist "%~dp0_runtime\required-files.txt" (
  echo ERROR: _runtime\required-files.txt was not found.
  echo Apply the HF5 patch again or extract the HF5 full package to a new folder.
  pause
  exit /b 1
)

set "MISSING_RUNTIME_FILE="
for /f "usebackq delims=" %%F in ("%~dp0_runtime\required-files.txt") do (
  if not "%%F"=="" if not exist "%~dp0%%F" (
    echo ERROR: Required game file was not found: %%F
    set "MISSING_RUNTIME_FILE=1"
  )
)
if defined MISSING_RUNTIME_FILE (
  echo.
  echo The game folder is incomplete. Apply the HF5 patch again, or extract the HF5 full package to a new folder.
  pause
  exit /b 1
)

rem Prefer Python's threaded server when Python is already installed.
where py >nul 2>nul
if not errorlevel 1 (
  py -3 -c "import sys" >nul 2>nul
  if not errorlevel 1 (
    py -3 "%~dp0server.py"
    exit /b %errorlevel%
  )
)

where python >nul 2>nul
if not errorlevel 1 (
  python -c "import sys" >nul 2>nul
  if not errorlevel 1 (
    python "%~dp0server.py"
    exit /b %errorlevel%
  )
)

set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS_EXE%" set "PS_EXE=powershell.exe"

if not exist "%~dp0_runtime\portable_server.ps1" (
  echo ERROR: _runtime\portable_server.ps1 was not found.
  pause
  exit /b 1
)

"%PS_EXE%" -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0_runtime\portable_server.ps1"
if errorlevel 1 (
  echo.
  echo The local server could not be started.
  echo Try extracting the ZIP to a normal folder such as Desktop.
  pause
)
