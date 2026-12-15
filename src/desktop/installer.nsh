!include "FileFunc.nsh"
!include "x64.nsh"

!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = Join-Path $$env:LOCALAPPDATA 'yourcanvas\bin'; $$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $$true); if ($$k.GetValueNames() -contains 'Path') { $$kind = $$k.GetValueKind('Path'); $$p = [string]$$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames); $$k.SetValue('Path', ((($$p -split ';') | Where-Object { $$_ -and $$_ -ne $$d }) -join ';'), $$kind) }; $$k.Close(); [Environment]::SetEnvironmentVariable('YOURCANVAS_PATH_SET', $$null, 'User'); Remove-Item -LiteralPath $$d -Recurse -Force -ErrorAction SilentlyContinue"`
    Pop $0
    ; Start at login: Electron names the value after the app's AppUserModelId, which main.ts sets to the app id.
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
    ; A home on this PC stops. Its task and firewall rule go by one administrator prompt, never in a silent uninstall.
    ; The home itself stays unless the person says so. Both scripts are windows-home.ts's REMOVE_SCRIPT and
    ; TAKE_BACK_SCRIPT, encoded (test/windows-home.test.ts checks they are the same).
    ; The one-click uninstaller calls SetSilent after its own confirm box, so ${Silent} is always true here: only /S
    ; on the command line is silent. The 64-bit wsl.exe and PowerShell: a 32-bit installer would get SysWOW64's.
    IfFileExists "$LOCALAPPDATA\yourcanvas\home\*.*" 0 yc_no_home
      ${DisableX64FSRedirection}
      nsExec::Exec `"$SYSDIR\wsl.exe" --terminate YourCanvas`
      Pop $0
      ${GetParameters} $1
      ClearErrors
      ${GetOptions} $1 "/S" $2
      ${If} ${Errors}
      yc_elevate:
        nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "try { $$p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile -NonInteractive -EncodedCommand JABFAHIAcgBvAHIAQQBjAHQAaQBvAG4AUAByAGUAZgBlAHIAZQBuAGMAZQAgAD0AIAAnAFMAdABvAHAAJwAKAGkAZgAgACgARwBlAHQALQBOAGUAdABGAGkAcgBlAHcAYQBsAGwASAB5AHAAZQByAFYAUgB1AGwAZQAgAC0ATgBhAG0AZQAgACcAWQBvAHUAcgBDAGEAbgB2AGEAcwAtAEgAbwBtAGUAJwAgAC0ARQByAHIAbwByAEEAYwB0AGkAbwBuACAAUwBpAGwAZQBuAHQAbAB5AEMAbwBuAHQAaQBuAHUAZQApACAAewAgAFIAZQBtAG8AdgBlAC0ATgBlAHQARgBpAHIAZQB3AGEAbABsAEgAeQBwAGUAcgBWAFIAdQBsAGUAIAAtAE4AYQBtAGUAIAAnAFkAbwB1AHIAQwBhAG4AdgBhAHMALQBIAG8AbQBlACcAIAB9AAoAaQBmACAAKABHAGUAdAAtAFMAYwBoAGUAZAB1AGwAZQBkAFQAYQBzAGsAIAAtAFQAYQBzAGsATgBhAG0AZQAgACcAWQBvAHUAcgAgAEMAYQBuAHYAYQBzACAAaABvAG0AZQAnACAALQBFAHIAcgBvAHIAQQBjAHQAaQBvAG4AIABTAGkAbABlAG4AdABsAHkAQwBvAG4AdABpAG4AdQBlACkAIAB7ACAAVQBuAHIAZQBnAGkAcwB0AGUAcgAtAFMAYwBoAGUAZAB1AGwAZQBkAFQAYQBzAGsAIAAtAFQAYQBzAGsATgBhAG0AZQAgACcAWQBvAHUAcgAgAEMAYQBuAHYAYQBzACAAaABvAG0AZQAnACAALQBDAG8AbgBmAGkAcgBtADoAJABmAGEAbABzAGUAIAB9AA=='; exit $$p.ExitCode } catch { exit 1223 }"`
        Pop $0
        ${If} $0 != 0
          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Your home keeps starting until Windows allows removing what starts it. Try again?" IDRETRY yc_elevate
        ${EndIf}
        ; The task may have started the home again while Windows asked.
        nsExec::Exec `"$SYSDIR\wsl.exe" --terminate YourCanvas`
        Pop $0
        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also remove your home from this computer? Its sign-ins and tasks go too." IDNO yc_home_stays
        nsExec::Exec `"$SYSDIR\wsl.exe" --unregister YourCanvas`
        Pop $0
        ; A Linux that never came (its import failed) has no disk and cannot be unregistered: what the app wrote
        ; around it still goes. A disk that is there stays with a Linux that did not go.
        IfFileExists "$LOCALAPPDATA\yourcanvas\home\ext4.vhdx" +2 0
          StrCpy $0 0
        ${If} $0 == 0
          nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -EncodedCommand JABmACAAPQAgAEoAbwBpAG4ALQBQAGEAdABoACAAJABlAG4AdgA6AFUAUwBFAFIAUABSAE8ARgBJAEwARQAgACcALgB3AHMAbABjAG8AbgBmAGkAZwAnADsAIAAkAG0AIAA9ACAASgBvAGkAbgAtAFAAYQB0AGgAIAAkAGUAbgB2ADoATABPAEMAQQBMAEEAUABQAEQAQQBUAEEAIAAnAHkAbwB1AHIAYwBhAG4AdgBhAHMAXABoAG8AbQBlAFwAbQBhAGQAZQAuAGoAcwBvAG4AJwAKAGkAZgAgACgAKABUAGUAcwB0AC0AUABhAHQAaAAgACQAZgApACAALQBhAG4AZAAgACgAVABlAHMAdAAtAFAAYQB0AGgAIAAkAG0AKQApACAAewAgACQAbQBhAGQAZQAgAD0AIABHAGUAdAAtAEMAbwBuAHQAZQBuAHQAIAAtAEwAaQB0AGUAcgBhAGwAUABhAHQAaAAgACQAbQAgAC0AUgBhAHcAIAAtAEUAbgBjAG8AZABpAG4AZwAgAFUAVABGADgAIAB8ACAAQwBvAG4AdgBlAHIAdABGAHIAbwBtAC0ASgBzAG8AbgA7ACAAJAB0ACAAPQAgAFsASQBPAC4ARgBpAGwAZQBdADoAOgBSAGUAYQBkAEEAbABsAFQAZQB4AHQAKAAkAGYAKQA7ACAAJABzACAAPQAgACcAJwAKACQAbwB1AHQAIAA9ACAAZgBvAHIAZQBhAGMAaAAgACgAJABsACAAaQBuACAAWwByAGUAZwBlAHgAXQA6ADoAUwBwAGwAaQB0ACgAJAB0ACwAIAAnACgAPwA8AD0AXABuACkAJwApACkAIAB7ACAAaQBmACAAKAAkAGwAIAAtAG0AYQB0AGMAaAAgACcAXgBbACAAXAB0AF0AKgBcAFsAKABbAF4AXABdAF0AKwApAFwAXQBbACAAXAB0AF0AKgBcAHIAPwBcAG4APwAkACcAKQAgAHsAIAAkAHMAIAA9ACAAJABNAGEAdABjAGgAZQBzAFsAMQBdAC4AVAByAGkAbQAoACkAIAB9ADsAIAAkAGsAZQBlAHAAIAA9ACAAJABsAAoAZgBvAHIAZQBhAGMAaAAgACgAJAB4ACAAaQBuACAAJABtAGEAZABlACkAIAB7ACAAaQBmACAAKAAkAHMAIAAtAGUAcQAgACQAeAAuAHMAZQBjAHQAaQBvAG4AIAAtAGEAbgBkACAAJABsACAALQBtAGEAdABjAGgAIAAoACcAXgAoAFsAIABcAHQAXQAqACcAIAArACAAWwByAGUAZwBlAHgAXQA6ADoARQBzAGMAYQBwAGUAKAAkAHgALgBrAGUAeQApACAAKwAgACcAWwAgAFwAdABdACoAPQBbACAAXAB0AF0AKgApACcAIAArACAAWwByAGUAZwBlAHgAXQA6ADoARQBzAGMAYQBwAGUAKAAkAHgALgBzAGUAdAApACAAKwAgACcAKABbACAAXAB0AF0AKgBcAHIAPwBcAG4APwApACQAJwApACkAIAB7AAoAJABrAGUAZQBwACAAPQAgAGkAZgAgACgAJABuAHUAbABsACAALQBlAHEAIAAkAHgALgB3AGEAcwApACAAewAgAFsAcwB0AHIAaQBuAGcAXQBbAGMAaABhAHIAXQAwACAAfQAgAGUAbABzAGUAIAB7ACAAJABNAGEAdABjAGgAZQBzAFsAMQBdACAAKwAgACQAeAAuAHcAYQBzACAAKwAgACQATQBhAHQAYwBoAGUAcwBbADIAXQAgAH0AIAB9ACAAfQA7ACAAJABrAGUAZQBwACAAfQAKACQAcgAgAD0AIAAtAGoAbwBpAG4AIAAkAG8AdQB0ADsAIAAkAGQAIAA9ACAAJAByACAALQByAGUAcABsAGEAYwBlACAAJwAoAD8APAA9AFwAQQB8AFwAbgB8AFwAeAAwADAAKQBbACAAXAB0AF0AKgBcAFsAWwBeAFwAXQBcAHIAXABuAF0AKwBcAF0AWwAgAFwAdABdACoAKAA/ADoAXAByAD8AXABuAHwAXAB6ACkAKAA/ADoAWwAgAFwAdABdACoAXAByAD8AXABuAHwAXAB4ADAAMAApACoAXAB4ADAAMAAoAD8AOgBbACAAXAB0AF0AKgBcAHIAPwBcAG4AfABcAHgAMAAwACkAKgAoAD8APQBbACAAXAB0AF0AKgAoAD8AOgBcAFsAfABcAHoAKQApACcALAAgACcAJwAKACQAZQAgAD0AIAAkAGQAIAAtAGMAbgBlACAAJAByADsAIAAkAGQAIAA9ACAAJABkACAALQByAGUAcABsAGEAYwBlACAAJwBcAHgAMAAwACcALAAgACcAJwA7ACAAaQBmACAAKAAkAGUAKQAgAHsAIAAkAGQAIAA9ACAAJABkACAALQByAGUAcABsAGEAYwBlACAAJwAoAD8APAA9AFwAbgApACgAPwA6AFsAIABcAHQAXQAqAFwAcgA/AFwAbgApACsAXAB6ACcALAAgACcAJwAgAH0ACgBpAGYAIAAoACQAZAAgAC0AbQBhAHQAYwBoACAAJwBcAFMAJwApACAAewAgACQAYgBvAG0AIAA9ACAAWwBJAE8ALgBGAGkAbABlAF0AOgA6AFIAZQBhAGQAQQBsAGwAQgB5AHQAZQBzACgAJABmACkAWwAwAF0AIAAtAGUAcQAgADAAeABFAEYAOwAgAFsASQBPAC4ARgBpAGwAZQBdADoAOgBXAHIAaQB0AGUAQQBsAGwAVABlAHgAdAAoACQAZgAsACAAJABkACwAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQAIABUAGUAeAB0AC4AVQBUAEYAOABFAG4AYwBvAGQAaQBuAGcAKAAkAGIAbwBtACkAKQApACAAfQAgAGUAbABzAGUAIAB7ACAAUgBlAG0AbwB2AGUALQBJAHQAZQBtACAALQBMAGkAdABlAHIAYQBsAFAAYQB0AGgAIAAkAGYAIAB9ACAAfQA=`
          Pop $0
          ${If} $0 == 0
            RMDir /r "$LOCALAPPDATA\yourcanvas\home"
          ${EndIf}
        ${EndIf}
      ${EndIf}
      yc_home_stays:
      ${EnableX64FSRedirection}
    yc_no_home:
  ${endIf}
!macroend
