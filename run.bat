@echo off
cd /d "%~dp0desktop"
if not exist "..\frontend\node_modules" call npm --prefix ..\frontend install
if not exist node_modules call npm install
call npm start
