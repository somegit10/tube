@echo off
REM Double-click to open MathTube at http://localhost:8711 (YouTube's player needs a web address).
cd /d "%~dp0"
start "" http://localhost:8711/
python -m http.server 8711 --bind 127.0.0.1 || py -3 -m http.server 8711 --bind 127.0.0.1
pause
