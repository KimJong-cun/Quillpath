@echo off
cd /d "%~dp0"
setlocal
set "EI_DIFF_LOG=%TEMP%\ei-file-diff-%RANDOM%-%RANDOM%.log"
node demo.mjs %* > "%EI_DIFF_LOG%" 2>&1
if errorlevel 1 (
  type "%EI_DIFF_LOG%"
  if "%~1"=="" pause
  exit /b 1
)
if /i "%~1"=="--verify" type "%EI_DIFF_LOG%"
del "%EI_DIFF_LOG%"
