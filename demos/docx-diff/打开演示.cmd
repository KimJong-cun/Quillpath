@echo off
cd /d "%~dp0"
node demo.mjs %* > demo.log 2>&1
if errorlevel 1 (
  type demo.log
  if "%~1"=="" pause
  exit /b 1
)
