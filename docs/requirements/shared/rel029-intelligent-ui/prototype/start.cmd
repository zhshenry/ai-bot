@echo off
cd /d "%~dp0"
node --experimental-strip-types serve.ts --open
if errorlevel 1 pause
