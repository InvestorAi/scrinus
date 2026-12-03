@echo off
title SCRINUS Church OS - Local Server
echo Starting SCRINUS Church OS Local Server on http://localhost:8080...
powershell -ExecutionPolicy Bypass -File "%~dp0server.ps1"
pause

