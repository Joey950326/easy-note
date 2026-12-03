!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "WordFunc.nsh"

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro _easyNoteSkipDesktopShortcut _a _b _t _f
  StrCmp "$easyNoteSkipNewDesktopLink" "1" `${_t}`
  !insertmacro _isNoDesktopShortcut "" "" `${_t}` `${_f}`
!macroend

!macro customPageAfterChangeDir
  !include nsDialogs.nsh
  # Extend the generated flag instead of bypassing standard link creation/cleanup.
  !define easyNoteNoDesktopShortcutFlag `"" isNoDesktopShortcut ""`
  !undef isNoDesktopShortcut
  !define isNoDesktopShortcut `"" easyNoteSkipDesktopShortcut ""`
  Var easyNoteDesktopCheckbox
  Var easyNoteDesktopChoice
  Var easyNoteSkipNewDesktopLink
  Var easyNotePreviousInstallDir

  Page custom easyNoteShowShortcutOptions easyNoteSaveShortcutOptions

  Function easyNoteShowShortcutOptions
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    ${If} $LANGUAGE == 2052
      !insertmacro MUI_HEADER_TEXT "附加选项" "选择是否创建桌面快捷方式。"
      ${NSD_CreateCheckbox} 0 12u 100% 14u "创建桌面快捷方式"
    ${Else}
      !insertmacro MUI_HEADER_TEXT "Additional options" "Choose whether to create a desktop shortcut."
      ${NSD_CreateCheckbox} 0 12u 100% 14u "Create a desktop shortcut"
    ${EndIf}
    Pop $easyNoteDesktopCheckbox

    ${If} ${easyNoteNoDesktopShortcutFlag}
      EnableWindow $easyNoteDesktopCheckbox 0
    ${ElseIf} $easyNoteDesktopChoice != ${BST_UNCHECKED}
      ${NSD_Check} $easyNoteDesktopCheckbox
    ${EndIf}

    nsDialogs::Show
  FunctionEnd

  Function easyNoteSaveShortcutOptions
    ${NSD_GetState} $easyNoteDesktopCheckbox $easyNoteDesktopChoice
    StrCpy $easyNoteSkipNewDesktopLink "0"
    StrCpy $easyNotePreviousInstallDir ""
    ${If} $easyNoteDesktopChoice == ${BST_UNCHECKED}
      StrCpy $easyNoteSkipNewDesktopLink "1"
      ${If} ${FileExists} "$DESKTOP\${SHORTCUT_NAME}.lnk"
      ${AndIfNot} ${easyNoteNoDesktopShortcutFlag}
        ReadRegStr $easyNotePreviousInstallDir SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
        ${If} $easyNotePreviousInstallDir != ""
          # The assisted template can remove links even on same-directory overwrite.
          StrCpy $easyNoteSkipNewDesktopLink "0"
          InitPluginsDir
          CreateDirectory "$PLUGINSDIR\easy-note-desktop"
          CopyFiles /SILENT /FILESONLY "$DESKTOP\${SHORTCUT_NAME}.lnk" "$PLUGINSDIR\easy-note-desktop"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  FunctionEnd
!macroend

!macro customInstall
  ${If} $easyNotePreviousInstallDir == $INSTDIR
  ${AndIf} ${FileExists} "$PLUGINSDIR\easy-note-desktop\${SHORTCUT_NAME}.lnk"
    CopyFiles /SILENT /FILESONLY "$PLUGINSDIR\easy-note-desktop\${SHORTCUT_NAME}.lnk" "$DESKTOP"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
  ${EndIf}
!macroend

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
  # Keep the assisted installer per-user, including when started with explicit options.
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/allusers" $R1
  ${IfNot} ${Errors}
    MessageBox MB_OK|MB_ICONEXCLAMATION "Easy Note 安装包仅支持当前用户安装。" /SD IDOK
    SetErrorLevel 1
    Quit
  ${EndIf}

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
