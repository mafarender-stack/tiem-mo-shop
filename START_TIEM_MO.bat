@echo off
cd /d "%~dp0"
echo Dang khoi dong Tiem Mo Shop tai http://localhost:3001 ...
start "" http://localhost:3001
node server/index.mjs
pause
