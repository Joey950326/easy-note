!include "LogicLib.nsh"
!include "WordFunc.nsh"

!macro easyNoteReadInstalledVersion ROOT KEY
  ReadRegStr $0 ${ROOT} "${KEY}" "DisplayVersion"
  ReadRegStr $1 ${ROOT} "${KEY}" "UninstallString"
!macroend

!macro easyNoteBlockMachineInstall KEY
  !insertmacro easyNoteReadInstalledVersion HKLM "${KEY}"
  ${If} $0 != ""
  ${OrIf} $1 != ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "检测到为所有用户安装的 Easy Note。当前安装包仅支持当前用户，安装已停止。" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
!macroend

!macro customInit
  # Run before electron-builder checks running processes or invokes the old uninstaller.
  !insertmacro easyNoteBlockMachineInstall "${UNINSTALL_REGISTRY_KEY}"
  !ifdef UNINSTALL_REGISTRY_KEY_2
    !insertmacro easyNoteBlockMachineInstall "${UNINSTALL_REGISTRY_KEY_2}"
  !endif
  SetRegView 32
  !insertmacro easyNoteBlockMachineInstall "${UNINSTALL_REGISTRY_KEY}"
  !ifdef UNINSTALL_REGISTRY_KEY_2
    !insertmacro easyNoteBlockMachineInstall "${UNINSTALL_REGISTRY_KEY_2}"
  !endif
  SetRegView 64

  !insertmacro easyNoteReadInstalledVersion HKCU "${UNINSTALL_REGISTRY_KEY}"
  !ifdef UNINSTALL_REGISTRY_KEY_2
    ${If} $0 == ""
    ${AndIf} $1 == ""
      !insertmacro easyNoteReadInstalledVersion HKCU "${UNINSTALL_REGISTRY_KEY_2}"
    ${EndIf}
  !endif
  ${If} $0 == ""
  ${AndIf} $1 == ""
    Goto easyNoteInstallAllowed
  ${EndIf}

  ${If} ${Silent}
    SetErrorLevel 1
    Quit
  ${EndIf}

  # NSIS VersionCompare is numeric. Do not silently downgrade an unknown version.
  StrLen $R0 $0
  System::Call 'shlwapi::StrSpnW(w r0, w "0123456789.") i .r1'
  ${WordFind} "$0" "." "+1" $2
  ${WordFind} "$0" "." "+2" $3
  ${WordFind} "$0" "." "+3" $4
  ${If} $1 != $R0
  ${OrIf} $2 == ""
  ${OrIf} $3 == ""
  ${OrIf} $4 == ""
  ${OrIf} "$2.$3.$4" != $0
    MessageBox MB_OK|MB_ICONEXCLAMATION "无法确认已安装的 Easy Note 版本，安装已停止。" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}
  ${VersionCompare} "$0" "${VERSION}" $1
  ${If} $1 == 1
    MessageBox MB_OK|MB_ICONEXCLAMATION "已安装 Easy Note $0，本安装包为 ${VERSION}。不支持降级安装。" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}

  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "已安装 Easy Note $0，本安装包为 ${VERSION}。$\r$\n是否覆盖安装？现有笔记和设置将保留。" /SD IDNO IDYES easyNoteInstallAllowed
  SetErrorLevel 1
  Quit
  easyNoteInstallAllowed:
!macroend
