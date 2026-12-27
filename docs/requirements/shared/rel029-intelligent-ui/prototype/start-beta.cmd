@echo off
cd /d "%~dp0..\..\..\..\.."
node --experimental-strip-types docs/requirements/shared/rel029-intelligent-ui/prototype/beta-preview.mjs
if errorlevel 1 pause
