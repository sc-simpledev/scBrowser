; The Windows installer's words. Its pictures are installerSidebar.bmp (welcome and last page) and
; installerHeader.bmp (the pages between), drawn by scripts/installer-art.cjs from art/installer-art.html.
; Pages: Welcome, who it's for, where it goes, installing, ready. Updates skip straight to installing.

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Install scTerra"
  !define MUI_WELCOMEPAGE_TEXT "A fast, private browser with AI built in.$\r$\n$\r$\nIt takes about a minute, needs no restart, and keeps itself up to date from then on.$\r$\n$\r$\nChoose Next to begin."
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend

; Inserted just before the installing page, so these reach it and the last page.
!macro customPageAfterChangeDir
  !define MUI_PAGE_HEADER_TEXT "Installing scTerra"
  !define MUI_PAGE_HEADER_SUBTEXT "This takes about a minute."
  !define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "scTerra is installed"
  !define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "Choose Next to finish."
  !define MUI_FINISHPAGE_TITLE "scTerra is ready"
  !define MUI_FINISHPAGE_TEXT "It's in your Start menu and on your desktop.$\r$\n$\r$\nWhen it opens, you can bring your bookmarks and passwords over from another browser."
  !define MUI_FINISHPAGE_RUN_TEXT "Open scTerra now"
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Remove scTerra"
  !define MUI_WELCOMEPAGE_TEXT "This removes scTerra from this computer.$\r$\n$\r$\nYour profile (bookmarks, history and saved passwords) is left where it is, so installing again brings it back.$\r$\n$\r$\nChoose Next to continue."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend
