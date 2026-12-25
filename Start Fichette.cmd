@echo off
start "Fichette" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
