; ASHA-Setup.exe /S /SERVER=https://asha.example.com
; saves everybody the question for the address. A policy can fix it instead, see
; the README.
!macro customInstall
  ${GetParameters} $R0
  ClearErrors
  ; The first character of the option also ends its value, and an address is full
  ; of slashes. With the space in front, only a space does.
  ${GetOptions} " $R0" " /SERVER=" $R1
  ${IfNot} ${Errors}
    WriteRegStr HKCU "Software\ASHA" "Server" "$R1"
  ${EndIf}
!macroend

; What the app itself has left behind: registry entries, and the installer that the
; updater keeps to download only the differences to it.
!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "com.asha.desktop"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "com.asha.desktop"
    DeleteRegKey HKCU "Software\Classes\asha"
    DeleteRegKey HKCU "Software\ASHA"
    RMDir /r "$LOCALAPPDATA\asha-updater"
  ${EndIf}
!macroend
