@echo off
cd /d "%~dp0..\..\..\..\.."
node --experimental-strip-types docs/requirements/shared/rel029-intelligent-ui/prototype/desktop.ts
if errorlevel 1 pause
