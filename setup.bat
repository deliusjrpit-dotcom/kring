@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Kring setup
echo.
echo  ==== Kring setup (eenmalig) ====
echo.
where node >nul 2>nul || (echo [!] Node.js niet gevonden. Installeer het via https://nodejs.org en start dit opnieuw. & pause & exit /b 1)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODEMAJOR=%%v
if %NODEMAJOR% LSS 22 (echo [!] Je hebt Node.js versie %NODEMAJOR%. Kring heeft versie 22 of nieuwer nodig: https://nodejs.org & pause & exit /b 1)
echo [1/4] App-onderdelen installeren...
call npm install --no-audit --no-fund || (echo [!] npm install mislukt & pause & exit /b 1)
set PY=python
where python >nul 2>nul || set PY=py
echo [2/4] AI Guardian installeren (Python)...
%PY% -m pip install --disable-pip-version-check nudenet onnxruntime tokenizers fastapi uvicorn python-multipart numpy || (echo [!] Python-onderdelen mislukt. Kring werkt wel, maar zonder AI Guardian. & goto ollama)
echo [3/4] AI-model downloaden (ongeveer 540 MB)...
%PY% ai\download_models.py
:ollama
echo [4/4] AI-team model Mistral downloaden via Ollama (ongeveer 4 GB)...
where ollama >nul 2>nul && (ollama pull mistral) || echo [i] Ollama niet gevonden, AI Judge/Helper/Verify draaien dan op simpele regels.
if not exist .env copy .env.example .env >nul
echo.
echo  ==== Klaar! Start Kring met start-kring.bat ====
pause
