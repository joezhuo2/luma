; The updater starts this installer while the app is still exiting. The stock
; running-app check then fails with "Failed to kill" on the half-closed
; process and leaves the passive window stuck, and it never looks at the
; luna-api sidecar, whose running exe cannot be overwritten. So they are
; ended here first, with the taskbar and Luna Files, retrying until none is left (taskkill exits 128 when
; nothing matches). No /T: this installer is a child of the app it replaces.
; shortcut: matches by image name, so a dev build running at update time is ended too; match on $INSTDIR if that bites
!macro LUNA_NATIVE ARGUMENT
  ${If} ${FileExists} "$INSTDIR\luna-bar.exe"
    ExecWait '"$INSTDIR\luna-bar.exe" ${ARGUMENT}'
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\luna-files.exe"
    ExecWait '"$INSTDIR\luna-files.exe" ${ARGUMENT}'
  ${EndIf}
!macroend

!macro GIVE_BACK_FOLDER VERB
  ReadRegStr $R0 HKCU "Software\Classes\${VERB}\command" ""
  ${If} $R0 == '"$INSTDIR\luna-files.exe" --open "%1"'
    DeleteRegValue HKCU "Software\Classes\${VERB}\command" "DelegateExecute"
    DeleteRegValue HKCU "Software\Classes\${VERB}\command" ""
    DeleteRegKey /ifempty HKCU "Software\Classes\${VERB}\command"
    DeleteRegKey /ifempty HKCU "Software\Classes\${VERB}"
  ${EndIf}
!macroend

!macro KEEP_TERMINALS
  Delete "$INSTDIR\luna-terminal-*.old"
  ${If} ${FileExists} "$INSTDIR\luna-terminal.exe"
    ClearErrors
    Rename "$INSTDIR\luna-terminal.exe" "$INSTDIR\luna-terminal-${VERSION}.old"
    ${If} ${Errors}
      ClearErrors
      ExecWait '"$INSTDIR\luna-terminal.exe" --quit'
      nsExec::Exec 'taskkill /F /IM luna-terminal.exe'
      Pop $R5
    ${Else}
      Delete "$INSTDIR\luna-terminal-${VERSION}.old"
      ClearErrors
    ${EndIf}
  ${EndIf}
!macroend

!macro FIND_LUMA
  ReadRegStr $R6 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Luma" "InstallLocation"
  StrCpy $R7 $R6 1
  ${If} $R7 == '"'
    StrCpy $R6 $R6 -1 1
  ${EndIf}
!macroend

!macro STOP_LUMA
  !insertmacro FIND_LUMA
  ${If} $R6 != ""
  ${AndIf} ${FileExists} "$R6\luma.exe"
    ${If} ${FileExists} "$R6\luma-bar.exe"
      ExecWait '"$R6\luma-bar.exe" --quit'
    ${EndIf}
    StrCpy $R9 0
    luma_stop_loop:
      nsExec::Exec 'taskkill /F /IM luma.exe'
      Pop $R8
      nsExec::Exec 'taskkill /F /IM crystal-api.exe'
      Pop $R7
      ${If} $R8 != 128
      ${OrIf} $R7 != 128
        IntOp $R9 $R9 + 1
        ${If} $R9 < 40
          Sleep 500
          Goto luma_stop_loop
        ${EndIf}
      ${EndIf}
    nsExec::Exec 'taskkill /F /IM luma-bar.exe'
    Pop $R8
    ${If} ${FileExists} "$R6\luma-bar.exe"
      ExecWait '"$R6\luma-bar.exe" --restore'
    ${EndIf}
  ${EndIf}
!macroend

!macro REPLACE_LUMA
  !insertmacro FIND_LUMA
  ${If} $R6 != ""
  ${AndIf} ${FileExists} "$R6\luma.exe"
  ${AndIf} ${FileExists} "$R6\uninstall.exe"
    ${If} ${FileExists} "$SMPROGRAMS\Luma.lnk"
    ${AndIfNot} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
      CreateShortcut "$SMPROGRAMS\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    ${EndIf}
    ${If} ${FileExists} "$DESKTOP\Luma.lnk"
    ${AndIfNot} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
      CreateShortcut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
    ${EndIf}
    ExecWait '"$R6\uninstall.exe" /S _?=$R6'
    Delete "$R6\uninstall.exe"
    RMDir "$R6"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $R6
  Push $R7
  !insertmacro REPLACE_LUMA
  CreateShortcut "$SMPROGRAMS\Luna Terminal.lnk" "$INSTDIR\luna-terminal.exe"
  Pop $R7
  Pop $R6
!macroend

!macro NSIS_HOOK_PREINSTALL
  Push $R5
  Push $R6
  Push $R7
  Push $R8
  Push $R9
  !insertmacro STOP_LUMA
  !insertmacro LUNA_NATIVE "--quit"
  !insertmacro KEEP_TERMINALS
  StrCpy $R9 0
  stop_loop:
    nsExec::Exec 'taskkill /F /IM "${MAINBINARYNAME}.exe"'
    Pop $R8
    nsExec::Exec 'taskkill /F /IM luna-api.exe'
    Pop $R7
    nsExec::Exec 'taskkill /F /IM luna-bar.exe'
    Pop $R6
    nsExec::Exec 'taskkill /F /IM luna-files.exe'
    Pop $R5
    ${If} $R8 != 128
    ${OrIf} $R7 != 128
    ${OrIf} $R6 != 128
    ${OrIf} $R5 != 128
      IntOp $R9 $R9 + 1
      ${If} $R9 < 40
        Sleep 500
        Goto stop_loop
      ${EndIf}
    ${EndIf}
  !insertmacro LUNA_NATIVE "--restore"
  Pop $R9
  Pop $R8
  Pop $R7
  Pop $R6
  Pop $R5
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro LUNA_NATIVE "--quit"
  nsExec::Exec 'taskkill /F /IM luna-bar.exe'
  Pop $0
  nsExec::Exec 'taskkill /F /IM luna-files.exe'
  Pop $0
  ${If} ${FileExists} "$INSTDIR\luna-terminal.exe"
    ExecWait '"$INSTDIR\luna-terminal.exe" --quit'
  ${EndIf}
  nsExec::Exec 'taskkill /F /IM luna-terminal.exe'
  Pop $0
  Delete "$INSTDIR\luna-terminal-*.old"
  Delete "$SMPROGRAMS\Luna Terminal.lnk"
  !insertmacro LUNA_NATIVE "--restore"
  ${If} $UpdateMode <> 1
    Push $R0
    !insertmacro GIVE_BACK_FOLDER "Folder\shell\open"
    !insertmacro GIVE_BACK_FOLDER "Folder\shell\explore"
    !insertmacro GIVE_BACK_FOLDER "CLSID\{52205fd8-5dfb-447d-801a-d0b52f2e83e1}\shell\opennewwindow"
    Pop $R0
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
    DeleteRegKey HKCU "Software\Classes\*\shell\Luna.Convert"
  ${EndIf}
!macroend
