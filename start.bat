@echo off
rem Double-click to run FixTrack. Data is kept in the .data folder.
cd /d "%~dp0"
rem Use the Node.js in .tools\node when present (24.24: avoids a Windows crash in Node 24.15).
if exist ".tools\node\node.exe" set "PATH=%~dp0.tools\node;%PATH%"
where node >nul 2>nul || (echo Node.js is not installed. Get it from https://nodejs.org & pause & exit /b 1)
node -v
if not exist node_modules (call npm install || (pause & exit /b 1))
call npm run app
pause
