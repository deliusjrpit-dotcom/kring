@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Kring
if not exist node_modules (echo Eerst setup.bat uitvoeren! & pause & exit /b 1)
set PY=python
where python >nul 2>nul || set PY=py
if exist ai\models\text\model.onnx start "Kring AI Guardian" /min cmd /c "cd ai && %PY% -m uvicorn app:app --host 127.0.0.1 --port 8000"
if exist ai\models\text\model.onnx set AI_URL=http://127.0.0.1:8000
where ollama >nul 2>nul && set LLM_URL=http://127.0.0.1:11434
echo.
echo  Kring start... open http://localhost:3000 in je browser.
echo  Laat dit venster open. Sluit het om Kring te stoppen.
echo.
start "" http://localhost:3000
node server.js
pause
