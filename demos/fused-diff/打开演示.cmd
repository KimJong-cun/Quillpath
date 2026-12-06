@echo off
setlocal
cd /d "%~dp0"
set "EI_FUSED_LOG=%TEMP%\ei-fused-diff-%RANDOM%-%RANDOM%.log"
node demo.mjs %* > "%EI_FUSED_LOG%" 2>&1
if errorlevel 1 (
  type "%EI_FUSED_LOG%"
  if "%~1"=="" pause
  exit /b 1
)
if /i "%~1"=="--verify" type "%EI_FUSED_LOG%"
del "%EI_FUSED_LOG%"
