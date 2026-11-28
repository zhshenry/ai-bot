@echo off
cd /d "%~dp0"
node scripts/start-ai-bot.mjs
if errorlevel 1 pause
