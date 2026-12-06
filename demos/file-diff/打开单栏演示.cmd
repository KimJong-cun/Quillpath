@echo off
node "%~dp0demo.mjs" %* > "%~dp0demo.log" 2>&1
if not errorlevel 1 exit /b 0
type "%~dp0demo.log"
if "%~1"=="" pause
exit /b 1
