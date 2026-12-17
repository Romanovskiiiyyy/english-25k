@echo off
setlocal
chcp 65001 >nul
title English 25K
cd /d "%~dp0" || exit /b 1

if exist "%SystemRoot%\py.exe" (
    "%SystemRoot%\py.exe" -3 -c "import sys" >nul 2>&1
    if not errorlevel 1 goto :with_launcher
)
where.exe python.exe >nul 2>&1
if not errorlevel 1 (
    python.exe -c "import sys" >nul 2>&1
    if not errorlevel 1 goto :with_python
)
echo Не знайдено Python 3.
goto :failed

:with_launcher
"%SystemRoot%\py.exe" -3 -X utf8 "scripts\preview_local.py" %*
if errorlevel 1 goto :failed
exit /b 0

:with_python
python.exe -X utf8 "scripts\preview_local.py" %*
if errorlevel 1 goto :failed
exit /b 0

:failed
if /i not "%~1"=="--no-browser" pause
exit /b 1
