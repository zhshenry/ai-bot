!ifndef BUILD_UNINSTALLER
Var stagePipe
Var stageOwner
Var stageDir
Var stageToken
Var previousDir

!macro VerifyAiBotFile name digest
  ${StdUtils.HashFile} $0 "SHA2-256" "$stageDir\${name}"
  StrCmp $0 "${digest}" +2
  Goto discard_stage
!macroend

!macro customInit
  !finalize 'node "${PROJECT_DIR}\scripts\release\stage-receipt.mjs" "%1"' = 0
  ${StdUtils.GetParameter} $0 "ai-bot-stage" ""
  StrCmp $0 "" normal_install
  SetSilent silent
  SetErrorLevel 1
  System::Call 'ole32::CLSIDFromString(w r0, g .r1)i.r2'
  StrCmp $2 0 0 stage_end
  StrCmp $0 $1 0 stage_end
  StrCpy $stageToken $0
  StrCpy $stageDir "$INSTDIR.stage-$stageToken"
  StrCpy $previousDir "$INSTDIR.previous-$stageToken"
  ; A stage belongs to the installed desktop process, never a caller-supplied path.
  System::Call 'kernel32::CreateFileW(w "\\.\pipe\AI-Bot-stage-$stageToken", i 0xc0000000, i 0, p 0, i 3, i 0x110000, p 0)p.r2'
  StrCmp $2 -1 stage_end
  StrCpy $stagePipe $2
  System::Call 'kernel32::GetNamedPipeServerProcessId(p r2, *i .r3)i.r4'
  StrCmp $4 0 stage_end
  System::Call 'kernel32::OpenProcess(i 0x101000, i 0, i r3)p.r4'
  StrCmp $4 0 stage_end
  StrCpy $stageOwner $4
  System::Call 'kernel32::QueryFullProcessImageNameW(p r4, i 0, w .r5, *i ${NSIS_MAX_STRLEN})i.r6'
  StrCmp $6 0 stage_end
  StrCpy $appExe "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  StrCmp $5 "$appExe" 0 stage_end
  System::Call 'kernel32::CreateDirectoryW(w "$stageDir", p 0)i.r0'
  StrCmp $0 0 stage_end
  InitPluginsDir
  ClearErrors
  SetOutPath "$stageDir"
  IfErrors discard_stage
  SetCompress off
  File /oname=$PLUGINSDIR\app-64.7z "${APP_64}"
  !ifdef COMPRESS
    SetCompress "${COMPRESS}"
  !endif
  Nsis7z::Extract "$PLUGINSDIR\app-64.7z"
  !tempfile checks
  !system 'node "${PROJECT_DIR}\scripts\release\stage-manifest.mjs" "${APP_64}" "${checks}"' = 0
  !include "${checks}"
  !delfile "${checks}"
  ClearErrors
  File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
  !ifdef UNINSTALLER_ICON
    File /oname=uninstallerIcon.ico "${UNINSTALLER_ICON}"
  !endif
  IfErrors discard_stage
  SetOutPath "$PLUGINSDIR"
  Delete "$PLUGINSDIR\app-64.7z"

  ; R = ready, C = user requested commit, A = installer is waiting for app exit.
  System::Call 'kernel32::WriteFile(p $stagePipe, *i 82, i 1, *i .r1, p 0)i.r2'
  StrCmp $2 0 discard_stage
  System::Call 'kernel32::ReadFile(p $stagePipe, *i .r0, i 1, *i .r1, p 0)i.r2'
  StrCmp $2 0 discard_stage
  StrCmp $1 1 0 discard_stage
  IntOp $0 $0 & 255
  StrCmp $0 67 0 discard_stage
  System::Call 'kernel32::WriteFile(p $stagePipe, *i 65, i 1, *i .r1, p 0)i.r2'
  StrCmp $2 0 discard_stage
  System::Call 'kernel32::WaitForSingleObject(p $stageOwner, i 60000)i.r0'
  StrCmp $0 0 0 discard_stage
  StrCpy $0 60
  retry_switch:
    ClearErrors
    Rename "$INSTDIR" "$previousDir"
    IfErrors 0 switch_ready
    Sleep 100
    IntOp $0 $0 - 1
    IntCmp $0 0 restart_previous restart_previous retry_switch
  switch_ready:
    ClearErrors
    Rename "$stageDir" "$INSTDIR"
    IfErrors restore_previous
    ${StdUtils.ExecShellWaitEx} $0 $1 "$appExe" "open" "--ai-bot-updated=$stageToken"
    StrCmp $0 "error" rollback
    ; StdUtils returns hProc:XXXXXXXX, while WaitForSingleObject needs a numeric handle.
    StrCpy $2 $1 6
    StrCmp $2 "hProc:" 0 stage_end
    StrCpy $1 $1 "" 6
    StrCpy $1 "0x$1"
    StrCpy $3 600
  wait_started:
    IfFileExists "$INSTDIR\.started-$stageToken" confirmed
    System::Call 'kernel32::WaitForSingleObject(p r1, i 200)i.r2'
    IfFileExists "$INSTDIR\.started-$stageToken" confirmed
    StrCmp $2 0 rollback
    StrCmp $2 258 0 stage_end
    IntOp $3 $3 - 1
    IntCmp $3 0 stage_end stage_end wait_started
  confirmed:
    Delete "$INSTDIR\.started-$stageToken"
    WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "${VERSION}"
    SetErrorLevel 0
    RMDir /r "$previousDir"
    Quit
  rollback:
    ClearErrors
    Rename "$INSTDIR" "$stageDir"
    IfErrors stage_end
  restore_previous:
    ClearErrors
    Rename "$previousDir" "$INSTDIR"
    IfErrors stage_end
  restart_previous:
    Exec '"$appExe"'
  discard_stage:
    SetOutPath "$PLUGINSDIR"
    RMDir /r "$stageDir"
  stage_end:
    Quit
  normal_install:
!macroend
!endif
