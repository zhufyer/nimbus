; Nimbus installer for Windows (per-user, no admin). Build: makensis -DARCH=x64 -DVERSION=1.1.0 -DEXE=path\to\Nimbus.exe installer.nsi
Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!ifndef ARCH
  !define ARCH x64
!endif
Name "Nimbus"
OutFile "..\dist\Nimbus-${VERSION}-windows-${ARCH}-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Nimbus"
InstallDirRegKey HKCU "Software\Nimbus" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Nimbus ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Nimbus"
VIAddVersionKey "FileDescription" "Nimbus Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "MIT"
!define MUI_ICON "..\core\winres\icon.ico"
!define MUI_UNICON "..\core\winres\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\Nimbus.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Farsi"

Section "Nimbus" SecMain
  SetOutPath "$INSTDIR"
  ; close a running copy so the file can be replaced
  nsExec::Exec 'taskkill /F /IM Nimbus.exe'
  File "/oname=Nimbus.exe" "${EXE}"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\Nimbus"
  CreateShortcut "$SMPROGRAMS\Nimbus\Nimbus.lnk" "$INSTDIR\Nimbus.exe"
  CreateShortcut "$DESKTOP\Nimbus.lnk" "$INSTDIR\Nimbus.exe"
  WriteRegStr HKCU "Software\Nimbus" "InstallDir" "$INSTDIR"
  !define UK "Software\Microsoft\Windows\CurrentVersion\Uninstall\Nimbus"
  WriteRegStr HKCU "${UK}" "DisplayName" "Nimbus"
  WriteRegStr HKCU "${UK}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UK}" "Publisher" "zhufyer"
  WriteRegStr HKCU "${UK}" "DisplayIcon" "$INSTDIR\Nimbus.exe"
  WriteRegStr HKCU "${UK}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UK}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UK}" "URLInfoAbout" "https://dev.staffwind.ir/nimbus/"
  WriteRegDWORD HKCU "${UK}" "NoModify" 1
  WriteRegDWORD HKCU "${UK}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM Nimbus.exe'
  Delete "$INSTDIR\Nimbus.exe"
  Delete "$INSTDIR\Nimbus.exe.old"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\Nimbus\Nimbus.lnk"
  RMDir "$SMPROGRAMS\Nimbus"
  Delete "$DESKTOP\Nimbus.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Nimbus"
  DeleteRegKey HKCU "Software\Nimbus"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Nimbus"
SectionEnd
