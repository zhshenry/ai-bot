@echo off
setlocal
cd /d "%~dp0..\..\..\..\.."
set "AI_BOT_EVAL_LIVE=1"
node --experimental-strip-types docs/requirements/shared/rel029-intelligent-ui/prototype/desktop.ts --live
if errorlevel 1 pause
