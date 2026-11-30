@echo off
REM Double-click to open PhysicsTube at http://localhost:8712 (YouTube's player needs a web address).
cd /d "%~dp0"
start "" http://localhost:8712/
python -m http.server 8712 --bind 127.0.0.1 || py -3 -m http.server 8712 --bind 127.0.0.1
pause
