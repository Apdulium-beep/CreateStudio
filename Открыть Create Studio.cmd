@echo off
if exist "%~dp0dist\v0.11.0\Create Studio-win32-x64\Create Studio.exe" (
  start "" "%~dp0dist\v0.11.0\Create Studio-win32-x64\Create Studio.exe"
  exit /b
)
start "Create Studio" "%~dp0index.html"
