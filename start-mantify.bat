@echo off
title Mantify
cd /d "%~dp0"
if not exist node_modules (
  echo Installing Mantify for the first time...
  call npm install
)
call npm start
pause
