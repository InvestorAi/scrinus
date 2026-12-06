; Scrinus installer customisation (electron-builder includes this
; file automatically when it sits in the build resources folder).
;
; Uninstall asks — in plain words — whether the church's Scrinus
; data on this computer should go with the app or stay for a future
; reinstall. Default is to KEEP it: an accidental uninstall must
; never take a church's songs and settings with it.

!macro customUnInstall
  MessageBox MB_YESNO|MB_ICONQUESTION "Remove the Scrinus data stored on this computer as well?$\r$\n$\r$\nThis is the app's local data (its library storage and settings on this PC). Your church account and anything synced to it are not affected.$\r$\n$\r$\nChoose Yes to remove the local data too, or No to keep it — it will be waiting if Scrinus is installed again." /SD IDNO IDYES scrinusRemoveData IDNO scrinusKeepData
  scrinusRemoveData:
    RMDir /r "$APPDATA\Scrinus"
    RMDir /r "$LOCALAPPDATA\Scrinus"
  scrinusKeepData:
!macroend
