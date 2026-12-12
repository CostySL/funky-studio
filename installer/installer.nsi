; MrFreeman's Funky Studio: one-file offline installer.
; Built by scripts/make-installer.js, which passes in: VERSION OUTFILE APPDIR VENDOR ICON MARKER (and optionally VCREDIST).
Unicode true
!define APPNAME "MrFreeman's Funky Studio"
!define EXENAME "MrFreemans Funky Studio.exe"
!define REGKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MrFreemansFunkyStudio"

Name "${APPNAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\MrFreemans Funky Studio"
InstallDirRegKey HKCU "Software\MrFreemansFunkyStudio" "InstallDir"
RequestExecutionLevel user          ; no administrator needed; the app keeps its projects and data in its own folder
SetCompressor lzma
SetCompressorDictSize 32
BrandingText "${APPNAME} ${VERSION}"

!include MUI2.nsh
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXENAME}"
!define MUI_FINISHPAGE_RUN_TEXT "Start ${APPNAME}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "${APPNAME} installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "${APPNAME}"

Section "Install"
  SetOutPath "$INSTDIR"
  SetOverwrite on
  SetCompress auto
  File /r "${APPDIR}\*.*"

  ; tools the features need, so nothing has to be downloaded on this computer
  SetOverwrite ifdiff
  SetOutPath "$INSTDIR\vendor\ffmpeg"
  File /r /x "*.part" "${VENDOR}\ffmpeg\*.*"
  SetOutPath "$INSTDIR\vendor\whisper\bin"
  File /r /x "*.part" "${VENDOR}\whisper\bin\*.*"
  SetCompress off                    ; the models are already compressed; storing them is faster
  SetOutPath "$INSTDIR\vendor\whisper\models"
  File /r /x "*.part" "${VENDOR}\whisper\models\*.*"
  SetOutPath "$INSTDIR\vendor\kokoro\models"
  File /r /x "*.part" "${VENDOR}\kokoro\models\*.*"
  SetCompress auto
  SetOutPath "$INSTDIR\vendor"
  File "/oname=.bundled" "${MARKER}"

!ifdef VCREDIST
  ; the voice engine needs the Microsoft Visual C++ runtime; install it only when it is missing
  ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
  StrCmp $0 1 vcdone
  SetOutPath "$PLUGINSDIR"
  File "/oname=vc_redist.x64.exe" "${VCREDIST}"
  DetailPrint "Installing the Microsoft Visual C++ runtime…"
  ExecWait '"$PLUGINSDIR\vc_redist.x64.exe" /install /quiet /norestart' $1
  vcdone:
!endif

  SetOutPath "$INSTDIR"
  CreateShortCut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortCut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXENAME}" "" "$INSTDIR\${EXENAME}" 0
  CreateShortCut "$SMPROGRAMS\${APPNAME}\Uninstall.lnk" "$INSTDIR\Uninstall.exe"

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\MrFreemansFunkyStudio" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${REGKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${REGKEY}" "DisplayIcon" "$INSTDIR\${EXENAME}"
  WriteRegStr HKCU "${REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${REGKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REGKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REGKEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  ; Remove the program but keep the person's own work: projects, sounds, exports, recordings and the cache.
  FindFirst $0 $1 "$INSTDIR\*.*"
  next:
    StrCmp $1 "" finished
    StrCmp $1 "." skip
    StrCmp $1 ".." skip
    StrCmp $1 "projects" skip
    StrCmp $1 "sounds" skip
    StrCmp $1 "exports" skip
    StrCmp $1 "recordings" skip
    StrCmp $1 "data" skip
    IfFileExists "$INSTDIR\$1\*.*" isdir
    Delete "$INSTDIR\$1"
    Goto skip
    isdir:
    RMDir /r "$INSTDIR\$1"
    skip:
    FindNext $0 $1
    Goto next
  finished:
  FindClose $0
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${REGKEY}"
  DeleteRegKey HKCU "Software\MrFreemansFunkyStudio"
SectionEnd
