@echo off
setlocal
cd /d "%~dp0"
title Building MrFreeman's Funky Studio
echo.
echo  Building MrFreemans Funky Studio.exe. The first time this takes a few minutes.
echo.

call npm install
if errorlevel 1 goto fail
call npm run package
if errorlevel 1 goto fail

set "APPDIR=%~dp0release\MrFreemans Funky Studio-win32-x64"
if not exist "%APPDIR%\MrFreemans Funky Studio.exe" goto fail

rem The folder path may contain an apostrophe, so it is passed in an environment variable, not typed into the command.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=$env:APPDIR; $exe=Join-Path $d 'MrFreemans Funky Studio.exe'; $n='MrFreeman'+[char]39+'s Funky Studio.lnk'; $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) $n)); $s.TargetPath=$exe; $s.WorkingDirectory=$d; $s.Save()"
if errorlevel 1 echo  (The Desktop shortcut could not be made. You can still open the program from the folder below.)

echo.
echo  Done. There is now a MrFreeman's Funky Studio shortcut on your Desktop.
echo  The program itself is in:  %APPDIR%
echo.
start "" "%APPDIR%"
pause
exit /b 0

:fail
echo.
echo  Something went wrong. Please copy the messages above and send them to me.
echo.
pause
exit /b 1
