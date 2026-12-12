@echo off
setlocal
cd /d "%~dp0"
title Making the MrFreeman's Funky Studio installer
echo.
echo  Making ONE installer file that has everything inside it.
echo  Run this on the computer where the program already works. It takes a while the first time.
echo.

if not exist node_modules call npm install
if errorlevel 1 goto fail
node scripts\make-installer.js
if errorlevel 1 goto fail

echo.
start "" "%~dp0installer-out"
pause
exit /b 0

:fail
echo.
echo  Something went wrong. Please copy the messages above and send them to me.
echo.
pause
exit /b 1
