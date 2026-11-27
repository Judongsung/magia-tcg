@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>&1
if not errorlevel 1 (
  py -3 "_art_tools\update_art_manifest.py"
) else (
  where python >nul 2>&1
  if errorlevel 1 (
    echo Python 3 was not found.
    echo Install Python 3 and try again.
    pause
    exit /b 1
  )
  python "_art_tools\update_art_manifest.py"
)

if errorlevel 1 (
  echo.
  echo Artwork manifest update failed.
  pause
  exit /b 1
)

echo.
echo Artwork manifest updated successfully.
echo Refresh the browser with Ctrl+F5.
pause
endlocal
