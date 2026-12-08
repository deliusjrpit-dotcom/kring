@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Kring online (Cloudflare-tunnel)
if not exist cloudflared.exe (
  echo Cloudflare-tunnel downloaden, eenmalig ongeveer 60 MB...
  powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile 'cloudflared.exe'"
)
if not exist cloudflared.exe (echo [!] Download mislukt. Check je internet. & pause & exit /b 1)
echo.
echo  ===========================================================
echo   Kring gaat online. Laat start-kring.bat OOK open staan.
echo   Zoek hieronder de regel met  https://....trycloudflare.com
echo   Dat is je openbare link: deel hem met je vrienden.
echo   De link verandert elke keer dat je dit opnieuw start.
echo   Sluit dit venster om Kring weer offline te halen.
echo  ===========================================================
echo.
cloudflared.exe tunnel --url http://localhost:3000 --no-autoupdate
pause
