@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo ต้องติดตั้ง Node.js 20 ขึ้นไปก่อน
  pause
  exit /b 1
)
if not exist node_modules npm install
node scripts\start-local.js
pause
