; Custom hooks for the electron-builder NSIS installer.
;
; The stock assisted installer shows the same pages whether FLEXA is already
; installed or not. These hooks read the installed version from the registry
; and tell the user whether this run is a new install, an upgrade, a reinstall
; of the same version or a downgrade.

!ifndef BUILD_UNINSTALLER

!include WordFunc.nsh

Var flexaOldVersion
Var flexaWelcomeTitle
Var flexaWelcomeText
Var flexaFinishTitle
Var flexaFinishText
Var flexaProgressTitle
Var flexaProgressText
Var flexaDoneTitle
Var flexaDoneText

!define MUI_FINISHPAGE_TITLE "$flexaFinishTitle"
!define MUI_FINISHPAGE_TEXT "$flexaFinishText"
; The Swedish default reads "Kör FLEXA"
!define MUI_FINISHPAGE_RUN_TEXT "Starta ${PRODUCT_NAME}"

!macro customInit
  ReadRegStr $flexaOldVersion HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"

  ${if} $flexaOldVersion == ""
    StrCpy $flexaWelcomeTitle "Installera ${PRODUCT_NAME} ${VERSION}"
    StrCpy $flexaWelcomeText "Guiden installerar ${PRODUCT_NAME} ${VERSION} för din användare. Det krävs inga administratörsrättigheter.$\r$\n$\r$\nKlicka på Nästa för att fortsätta."
    StrCpy $flexaFinishTitle "${PRODUCT_NAME} är installerat"
    StrCpy $flexaFinishText "${PRODUCT_NAME} ${VERSION} är installerat och finns i Start-menyn."
    StrCpy $flexaProgressTitle "Installerar"
    StrCpy $flexaProgressText "Vänta medan ${PRODUCT_NAME} installeras."
    StrCpy $flexaDoneTitle "Installationen är klar"
    StrCpy $flexaDoneText "${PRODUCT_NAME} ${VERSION} är installerat."
  ${else}
    ; 0 = same version, 1 = installed is newer, 2 = this installer is newer
    ${VersionCompare} "$flexaOldVersion" "${VERSION}" $R0

    ${if} $R0 == 2
      StrCpy $flexaWelcomeTitle "Uppdatera ${PRODUCT_NAME}"
      StrCpy $flexaWelcomeText "${PRODUCT_NAME} $flexaOldVersion är installerat på datorn och uppdateras till ${VERSION}.$\r$\n$\r$\nDina registreringar och inställningar ligger kvar. Om ${PRODUCT_NAME} är igång stängs det innan uppdateringen.$\r$\n$\r$\nKlicka på Nästa för att uppdatera."
      StrCpy $flexaFinishTitle "${PRODUCT_NAME} är uppdaterat"
      StrCpy $flexaFinishText "${PRODUCT_NAME} är uppdaterat från $flexaOldVersion till ${VERSION}."
      StrCpy $flexaProgressTitle "Uppdaterar"
      StrCpy $flexaProgressText "Vänta medan ${PRODUCT_NAME} uppdateras till ${VERSION}."
      StrCpy $flexaDoneTitle "Uppdateringen är klar"
      StrCpy $flexaDoneText "${PRODUCT_NAME} är uppdaterat till ${VERSION}."
    ${elseif} $R0 == 0
      StrCpy $flexaWelcomeTitle "Installera om ${PRODUCT_NAME} ${VERSION}"
      StrCpy $flexaWelcomeText "${PRODUCT_NAME} ${VERSION} är redan installerat. Guiden ersätter programfilerna med samma version, vilket kan laga en skadad installation.$\r$\n$\r$\nDina registreringar och inställningar ligger kvar.$\r$\n$\r$\nKlicka på Nästa för att fortsätta."
      StrCpy $flexaFinishTitle "${PRODUCT_NAME} är ominstallerat"
      StrCpy $flexaFinishText "${PRODUCT_NAME} ${VERSION} är installerat på nytt."
      StrCpy $flexaProgressTitle "Installerar om"
      StrCpy $flexaProgressText "Vänta medan ${PRODUCT_NAME} installeras om."
      StrCpy $flexaDoneTitle "Ominstallationen är klar"
      StrCpy $flexaDoneText "${PRODUCT_NAME} ${VERSION} är installerat på nytt."
    ${else}
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "En nyare version av ${PRODUCT_NAME} ($flexaOldVersion) är redan installerad.$\r$\n$\r$\nVill du ersätta den med den äldre versionen ${VERSION}? Det rekommenderas inte." /SD IDNO IDYES flexaAllowDowngrade
      Quit
      flexaAllowDowngrade:
      StrCpy $flexaWelcomeTitle "Nedgradera ${PRODUCT_NAME}"
      StrCpy $flexaWelcomeText "${PRODUCT_NAME} $flexaOldVersion ersätts med den äldre versionen ${VERSION}.$\r$\n$\r$\nKlicka på Nästa för att fortsätta."
      StrCpy $flexaFinishTitle "${PRODUCT_NAME} är nedgraderat"
      StrCpy $flexaFinishText "${PRODUCT_NAME} är nedgraderat från $flexaOldVersion till ${VERSION}."
      StrCpy $flexaProgressTitle "Nedgraderar"
      StrCpy $flexaProgressText "Vänta medan ${PRODUCT_NAME} nedgraderas till ${VERSION}."
      StrCpy $flexaDoneTitle "Nedgraderingen är klar"
      StrCpy $flexaDoneText "${PRODUCT_NAME} är nedgraderat till ${VERSION}."
    ${endif}
  ${endif}
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "$flexaWelcomeTitle"
  !define MUI_WELCOMEPAGE_TEXT "$flexaWelcomeText"
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Inserted by electron-builder directly before the install progress page, so
; these headers apply to that page.
!macro customPageAfterChangeDir
  !define MUI_PAGE_HEADER_TEXT "$flexaProgressTitle"
  !define MUI_PAGE_HEADER_SUBTEXT "$flexaProgressText"
  !define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "$flexaDoneTitle"
  !define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "$flexaDoneText"
!macroend

; Always install for the current user only, so the installer never offers the
; all-users option that needs administrator rights.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; electron-builder copies the whole installer (about 110 MB) to
; %LOCALAPPDATA%\flexa-updater for differential auto-updates. FLEXA has no
; auto-update, so the copy is never used. Runs after that copy is made. A virus
; scanner may still be reading the fresh copy, so retry for up to 10 seconds.
!macro customInstall
  StrCpy $R8 0
  flexaRemoveUpdater:
    RMDir /r "$LOCALAPPDATA\flexa-updater"
    ${if} ${FileExists} "$LOCALAPPDATA\flexa-updater\*.*"
    ${andIf} $R8 < 20
      IntOp $R8 $R8 + 1
      Sleep 500
      Goto flexaRemoveUpdater
    ${endIf}
!macroend

!endif

!ifdef BUILD_UNINSTALLER

!include nsDialogs.nsh

; "1" when the user chose on the data page to remove everything. Stays empty
; in a silent uninstall and in the one an upgrade runs, so the data is kept.
Var flexaDeleteData
Var flexaDeleteBox

; A page after the uninstall welcome page where the user may also remove the
; registrations, settings, backups and logs. Unchecked by default.
!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
  UninstPage custom un.flexaDataPage un.flexaDataPageLeave

  ; Defined here and not at the top level: this file is included before
  ; MUI2, which provides MUI_HEADER_TEXT
  Function un.flexaDataPage
    !insertmacro MUI_HEADER_TEXT "Dina data" "Välj om dina registreringar ska ligga kvar på datorn."
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endIf}
    ${NSD_CreateLabel} 0 0 100% 62u "Dina registreringar, inställningar, säkerhetskopior och loggar ligger i $APPDATA\FLEXA.$\r$\n$\r$\nSom standard ligger de kvar efter avinstallationen, så att allt finns kvar om du installerar ${PRODUCT_NAME} igen.$\r$\n$\r$\nEn databas som du har flyttat till en annan mapp berörs aldrig av avinstallationen."
    Pop $0
    ${NSD_CreateCheckbox} 0 70u 100% 12u "Ta även bort mina registreringar, inställningar, säkerhetskopior och loggar"
    Pop $flexaDeleteBox
    ${if} $flexaDeleteData == "1"
      ${NSD_Check} $flexaDeleteBox
    ${endIf}
    nsDialogs::Show
  FunctionEnd

  Function un.flexaDataPageLeave
    ${NSD_GetState} $flexaDeleteBox $0
    ${if} $0 == ${BST_CHECKED}
      MessageBox MB_YESNO|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "Alla dina registreringar, inställningar, säkerhetskopior och loggar tas bort permanent och går inte att återställa.$\r$\n$\r$\nVill du fortsätta?" IDYES flexaDeleteConfirmed
      Abort
      flexaDeleteConfirmed:
      StrCpy $flexaDeleteData "1"
    ${else}
      StrCpy $flexaDeleteData "0"
    ${endIf}
  FunctionEnd
!macroend

; On uninstall, remove what Electron and Chromium recreate by themselves and keep
; the user's own data: flexa.sqlite and the backups next to it, backups\, logs\,
; local.json (database location, window size and zoom) and Local Storage (theme
; and view options). A database the user has moved elsewhere is never touched. If the user chose so on the data
; page, the whole data folder goes. When the uninstaller runs as part of an
; upgrade, only the updater copy is removed.
!macro customUnInstall
  RMDir /r "$LOCALAPPDATA\flexa-updater"
  ${if} ${isUpdated}
    ; Upgrade: keep everything
  ${elseIf} $flexaDeleteData == "1"
    RMDir /r "$APPDATA\FLEXA"
  ${else}
    RMDir /r "$APPDATA\FLEXA\Cache"
    RMDir /r "$APPDATA\FLEXA\Code Cache"
    RMDir /r "$APPDATA\FLEXA\GPUCache"
    RMDir /r "$APPDATA\FLEXA\GPUPersistentCache"
    RMDir /r "$APPDATA\FLEXA\DawnCache"
    RMDir /r "$APPDATA\FLEXA\DawnGraphiteCache"
    RMDir /r "$APPDATA\FLEXA\DawnWebGPUCache"
    RMDir /r "$APPDATA\FLEXA\GrShaderCache"
    RMDir /r "$APPDATA\FLEXA\ShaderCache"
    RMDir /r "$APPDATA\FLEXA\blob_storage"
    RMDir /r "$APPDATA\FLEXA\Shared Dictionary"
    RMDir /r "$APPDATA\FLEXA\Network"
    RMDir /r "$APPDATA\FLEXA\Session Storage"
    RMDir /r "$APPDATA\FLEXA\Extension State"
    RMDir /r "$APPDATA\FLEXA\Service Worker"
    RMDir /r "$APPDATA\FLEXA\IndexedDB"
    RMDir /r "$APPDATA\FLEXA\WebStorage"
    RMDir /r "$APPDATA\FLEXA\Crashpad"
    RMDir /r "$APPDATA\FLEXA\Partitioned WebStorage"
    Delete "$APPDATA\FLEXA\DIPS"
    Delete "$APPDATA\FLEXA\DIPS-wal"
    Delete "$APPDATA\FLEXA\DIPS-journal"
    Delete "$APPDATA\FLEXA\SharedStorage"
    Delete "$APPDATA\FLEXA\SharedStorage-wal"
    Delete "$APPDATA\FLEXA\declarative_performance_observer.db"
    Delete "$APPDATA\FLEXA\declarative_performance_observer.db-journal"
    Delete "$APPDATA\FLEXA\Local State"
    Delete "$APPDATA\FLEXA\Preferences"
    Delete "$APPDATA\FLEXA\lockfile"
    Delete "$APPDATA\FLEXA\TransportSecurity"
  ${endIf}
!macroend

!endif
