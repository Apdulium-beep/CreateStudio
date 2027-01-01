@echo off
if exist "%~dp0dist\current\Create Studio-win32-x64\Create Studio.exe" (
  start "" "%~dp0dist\current\Create Studio-win32-x64\Create Studio.exe"
  exit /b
)
if exist "%~dp0dist\releases\v0.11.0\Create Studio-win32-x64\Create Studio.exe" (
  start "" "%~dp0dist\releases\v0.11.0\Create Studio-win32-x64\Create Studio.exe"
  exit /b
)
start "Create Studio" "%~dp0index.html"
