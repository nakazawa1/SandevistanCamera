@echo off
cd /d "%~dp0"
echo Open http://localhost:8080 in your browser.
echo Press Ctrl+C to stop the local server.
node scripts/serve.mjs
pause
