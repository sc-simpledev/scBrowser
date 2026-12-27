; scTerra's own setup window, in place of the Windows wizard (electron-builder still does the installing).
;
; The window has no Windows frame: it is a flat page in notes/old/theme.html's look (white, or #121212 when
; Windows apps are dark), with Geist words, hairline rows and near-black buttons, sized for the screen's
; scale. Pages: Install (or Update), Installing, Ready. The uninstaller has the same three: Remove,
; Removing, Removed. Silent installs (updates from the app) show none of it.
;
; - Words are drawn by Windows in Geist, loaded for this process only from build/setup/Geist-*.ttf
;   (a folder with letters Geist lacks falls back to Segoe UI).
; - The logo, buttons, the link and the check are pictures, normal and under the pointer, rendered from
;   build/art/installer-art.html by scripts/installer-art.cjs for every scale (build/setup/<theme>-<scale>,
;   unpacked by build/setup/art.nsh) and opened with GDI+, as NSIS only reads BMPs.
; - A 40 ms timer swaps a button's picture and the pointer while it's over one, and moves the window
;   when it's dragged anywhere else. NSIS's own Next and Cancel stay, out of sight, for Enter, Escape and
;   screen readers.
; - Windows 11 rounds the corners and draws the edge; earlier Windows get a 1 px edge drawn here.
;
; Layout is in logical pixels on a 640 by 440 page (scPx scales them): the logo at 40,20, the title at
; 40,86, its words at 40,132, rows from y 200 every 44, buttons with their right edge at 600 and top at 372.

ManifestDPIAware true

!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh
!include "setup\art.nsh"

Var scScale
Var scTheme
Var scHair
Var scInset
Var scGdip
Var scPoint
Var scHand
Var scArrow
Var scFontTitle
Var scFontBody
Var scFontRow
Var scFontSmall
Var scPage
Var scGround
Var scPath
Var scHot
Var scDown
Var scBtn1
Var scBtn2
Var scBtn3
Var scBtn4
Var scImg1
Var scImg2
Var scImg3
Var scImg4
Var scHov1
Var scHov2
Var scHov3
Var scHov4

; Colours from packages/ui/src/tokens.css, light and dark (SetCtlColors only takes them as written).
!macro scColor HWND ROLE
  ${If} $scTheme == "dark"
    !if ${ROLE} == muted
      SetCtlColors ${HWND} 0xB5B5B5 0x121212
    !else if ${ROLE} == faint
      SetCtlColors ${HWND} 0x959595 0x121212
    !else if ${ROLE} == line
      SetCtlColors ${HWND} 0x2E2E2E 0x2E2E2E
    !else
      SetCtlColors ${HWND} 0xF2F2F2 0x121212
    !endif
  ${Else}
    !if ${ROLE} == muted
      SetCtlColors ${HWND} 0x555555 0xFFFFFF
    !else if ${ROLE} == faint
      SetCtlColors ${HWND} 0x737373 0xFFFFFF
    !else if ${ROLE} == line
      SetCtlColors ${HWND} 0xE4E4E4 0xE4E4E4
    !else
      SetCtlColors ${HWND} 0x111111 0xFFFFFF
    !endif
  ${EndIf}
!macroend

; OUT = VALUE logical pixels at the chosen scale.
!macro scPx OUT VALUE
  IntOp ${OUT} ${VALUE} * $scScale
  IntOp ${OUT} ${OUT} / 100
!macroend

; OUT = a Windows font: FACE at logical PX and WEIGHT, ClearType. Uses $9.
!macro scFont OUT PX WEIGHT FACE
  !insertmacro scPx $9 ${PX}
  IntOp $9 0 - $9
  System::Call 'gdi32::CreateFontW(i r9, i 0, i 0, i 0, i ${WEIGHT}, i 0, i 0, i 0, i 1, i 0, i 0, i 5, i 0, w "${FACE}")p.r9'
  StrCpy ${OUT} $9
!macroend

; A STATIC holding TEXT (variables welcome) on PARENT at logical X Y W H, coloured as ROLE, with
; STYLE added. Leaves it in $R5. Uses $R1 to $R6.
!macro scStatic PARENT X Y W H TEXT FONT ROLE STYLE
  !insertmacro scPx $R1 ${X}
  !insertmacro scPx $R2 ${Y}
  !insertmacro scPx $R3 ${W}
  !insertmacro scPx $R4 ${H}
  StrCpy $R6 "${TEXT}"
  ; WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | SS_NOPREFIX, so an & in a folder's name shows as it is.
  !define /math _scStyle ${STYLE} | 0x54000080
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w R6, i ${_scStyle}, i R1, i R2, i R3, i R4, p ${PARENT}, p 0, p 0, p 0)p.R5'
  !undef _scStyle
  SendMessage $R5 ${WM_SETFONT} ${FONT} 0
  !insertmacro scColor $R5 ${ROLE}
!macroend

!macro scText PARENT X Y W H TEXT FONT ROLE
  !insertmacro scStatic ${PARENT} ${X} ${Y} ${W} ${H} "${TEXT}" ${FONT} ${ROLE} 0
!macroend

; The page's colour: a STATIC over all of it, sent under everything else once the page is made (a
; dialog's own colour isn't reliable on NSIS's pages). Without SS_NOTIFY it lets the pointer through.
!macro scBackground
  System::Call 'user32::GetClientRect(p $scPage, p $scPoint)'
  System::Call '*$scPoint(i, i, i .R3, i .R4)'
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x54000000, i 0, i 0, i R3, i R4, p $scPage, p 0, p 0, p 0)p.R5'
  !insertmacro scColor $R5 text
  StrCpy $scGround $R5
!macroend

; Sends the page's colour under everything made after it (new windows go below older ones).
!macro scGroundDown
  System::Call 'user32::SetWindowPos(p $scGround, p 1, i 0, i 0, i 0, i 0, i 0x13)'
!macroend

; A hairline across the page at logical Y.
!macro scLine Y
  !insertmacro scPx $R1 40
  !insertmacro scPx $R2 ${Y}
  !insertmacro scPx $R3 560
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x54000000, i R1, i R2, i R3, i $scHair, p $scPage, p 0, p 0, p 0)p.R5'
  !insertmacro scColor $R5 line
!macroend

; A row under the title: the hairline above it, its label, and its value from logical x 160.
!macro scRow Y LABEL VALUE
  !define /math _scRowY ${Y} + 13
  !insertmacro scLine ${Y}
  !insertmacro scText $scPage 40 ${_scRowY} 112 20 "${LABEL}" $scFontRow muted
  !insertmacro scText $scPage 160 ${_scRowY} 440 20 "${VALUE}" $scFontRow text
  !undef _scRowY
!macroend

; The row with the folder, cut in the middle (SS_PATHELLIPSIS) when it's too long for WIDTH.
!macro scPathRow UN Y LABEL WIDTH
  !define /math _scRowY ${Y} + 13
  !insertmacro scLine ${Y}
  !insertmacro scText $scPage 40 ${_scRowY} 112 20 "${LABEL}" $scFontRow muted
  !insertmacro scStatic $scPage 160 ${_scRowY} ${WIDTH} 20 "$INSTDIR" $scFontRow text 0x8000
  !undef _scRowY
  StrCpy $scPath $R5
  Call ${UN}scPathFont
!macroend

; The three rows every page shows, and the hairline under them.
!macro scInstallRows UN LABEL WIDTH
  !insertmacro scPathRow "${UN}" 200 "${LABEL}" ${WIDTH}
  !insertmacro scRow 244 "Adds" "Start menu and desktop shortcuts"
  !insertmacro scRow 288 "Updates" "On its own, in the background"
  !insertmacro scLine 332
!macroend

!macro scRemoveRows UN
  !insertmacro scPathRow "${UN}" 200 "Removes" 440
  !insertmacro scRow 244 "Also removes" "Its Start menu and desktop shortcuts"
  !insertmacro scRow 288 "Keeps" "Your bookmarks, history and passwords"
  !insertmacro scLine 332
!macroend

; A picture button in SLOT, its right edge at RIGHT (physical pixels, a number or a variable) and its
; top at logical TOP; ONCLICK runs when it's clicked. Leaves its left edge in $R0. Uses $R1 to $R9.
!macro scButton UN SLOT NAME RIGHT TOP ONCLICK
  StrCpy $R0 ${RIGHT}
  Push "$PLUGINSDIR\sc-${NAME}.png"
  Call ${UN}scLoadPng
  Pop $scImg${SLOT}
  Push "$PLUGINSDIR\sc-${NAME}-hover.png"
  Call ${UN}scLoadPng
  Pop $scHov${SLOT}
  System::Call '*(i 0, i 0, i 0, i 0, i 0, p 0)p.R8'
  System::Call 'gdi32::GetObjectW(p $scImg${SLOT}, i 24, p R8)'
  System::Call '*$R8(i, i .R7, i .R9)'
  System::Free $R8
  IntOp $R0 $R0 - $R7
  !insertmacro scPx $R2 ${TOP}
  ${NSD_CreateBitmap} $R0 $R2 $R7 $R9 ""
  Pop $scBtn${SLOT}
  SendMessage $scBtn${SLOT} ${STM_SETIMAGE} ${IMAGE_BITMAP} $scImg${SLOT}
  ${NSD_OnClick} $scBtn${SLOT} ${ONCLICK}
!macroend

; The main button in slot 1 at the right, and the second in slot 2 just left of it.
!macro scButtons UN MAIN MAINCLICK SECOND SECONDCLICK
  !insertmacro scPx $R0 600
  !insertmacro scButton "${UN}" 1 ${MAIN} $R0 372 ${MAINCLICK}
  !insertmacro scPx $R1 8
  IntOp $R0 $R0 - $R1
  !insertmacro scButton "${UN}" 2 ${SECOND} $R0 372 ${SECONDCLICK}
!macroend

; The logo at the top left. Made here rather than with NSD_CreateBitmap, as the installing page is
; NSIS's own and nsDialogs can't add to it. Uses $R1 to $R5.
!macro scLogo UN
  Push "$PLUGINSDIR\sc-logo.png"
  Call ${UN}scLoadPng
  Pop $R4
  !insertmacro scPx $R1 40
  !insertmacro scPx $R2 20
  ; WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | SS_BITMAP, which takes the picture's own size.
  System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x5400000E, i R1, i R2, i 0, i 0, p $scPage, p 0, p 0, p 0)p.R5'
  SendMessage $R5 ${STM_SETIMAGE} ${IMAGE_BITMAP} $R4
!macroend

; Starts a page: its colour, the logo at the top left, the close button at the top right, and the
; version at the bottom left. Aborts (skips the page) if nsDialogs can't make one.
!macro scPageStart UN ONCLOSE
  nsDialogs::Create 1018
  Pop $scPage
  ${If} $scPage == error
    Abort
  ${EndIf}
  StrCpy $scBtn1 0
  StrCpy $scBtn2 0
  StrCpy $scBtn3 0
  StrCpy $scBtn4 0
  StrCpy $scImg4 0
  StrCpy $scHov4 0
  StrCpy $scHot 0
  !insertmacro scColor $scPage text
  !insertmacro scBackground
  !insertmacro scLogo "${UN}"
  !insertmacro scText $scPage 40 383 200 18 "Version ${VERSION}" $scFontSmall faint
  !insertmacro scPx $R0 626
  !insertmacro scButton "${UN}" 3 x $R0 14 ${ONCLOSE}
!macroend

; Shows the page, with the timer for the pointer, and NSIS's hidden Next carrying the main button's word.
!macro scPageShow UN NEXT
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:${NEXT}"
  !insertmacro scGroundDown
  ${NSD_CreateTimer} ${UN}scTimer 40
  nsDialogs::Show
!macroend

!macro scTitle TITLE SUBTITLE
  !insertmacro scText $scPage 40 86 560 40 "${TITLE}" $scFontTitle text
  !insertmacro scText $scPage 40 132 520 44 "${SUBTITLE}" $scFontBody muted
!macroend

; A finished page's title, after a teal check.
!macro scDoneTitle UN TITLE SUBTITLE
  Push "$PLUGINSDIR\sc-check.png"
  Call ${UN}scLoadPng
  Pop $0
  !insertmacro scPx $R1 40
  !insertmacro scPx $R2 94
  ${NSD_CreateBitmap} $R1 $R2 24 24 ""
  Pop $1
  SendMessage $1 ${STM_SETIMAGE} ${IMAGE_BITMAP} $0
  !insertmacro scText $scPage 76 86 524 40 "${TITLE}" $scFontTitle text
  !insertmacro scText $scPage 40 132 520 44 "${SUBTITLE}" $scFontBody muted
!macroend

; The installing page is NSIS's own (it runs the install): its parts are hidden or restyled, and the
; same words and rows as the first page are drawn on it. The bar sits where the buttons were.
!macro scProgressPage UN TITLE SUBTITLE
  SetAutoClose true
  FindWindow $scPage "#32770" "" $HWNDPARENT
  IntOp $0 $scInset * 2
  !insertmacro scPx $1 640
  IntOp $1 $1 - $0
  !insertmacro scPx $2 440
  IntOp $2 $2 - $0
  System::Call 'user32::SetWindowPos(p $scPage, p 0, i 0, i 0, i r1, i r2, i 0x16)'
  !insertmacro scColor $scPage text
  ${ForEach} $0 1005 1027 + 1
    GetDlgItem $1 $scPage $0
    ShowWindow $1 ${SW_HIDE}
  ${Next}
  !insertmacro scBackground
  !insertmacro scLogo "${UN}"
  !insertmacro scTitle "${TITLE}" "${SUBTITLE}"
  ; No theme, no border, smooth: 4 px of teal on a grey track. The theme names are a space, as the
  ; System plugin passes an empty string as NULL, which would keep the theme (and its own colours).
  GetDlgItem $0 $scPage 1004
  System::Call 'uxtheme::SetWindowTheme(p r0, w " ", w " ")'
  System::Call 'user32::GetWindowLongW(p r0, i -16)i.r1'
  IntOp $1 $1 & 0xFF7FFFFF
  IntOp $1 $1 | 1
  System::Call 'user32::SetWindowLongW(p r0, i -16, i r1)'
  System::Call 'user32::SetWindowLongW(p r0, i -20, i 0)'
  ${If} $scTheme == "dark"
    SendMessage $0 0x0409 0 0x00BEB83F
    SendMessage $0 0x2001 0 0x002A2A2A
  ${Else}
    SendMessage $0 0x0409 0 0x00A8A21E
    SendMessage $0 0x2001 0 0x00EDEDED
  ${EndIf}
  !insertmacro scPx $1 40
  !insertmacro scPx $2 390
  !insertmacro scPx $3 560
  !insertmacro scPx $4 4
  System::Call 'user32::SetWindowPos(p r0, p 0, i r1, i r2, i r3, i r4, i 0x34)'
!macroend

; Ends the installing page, once its rows are drawn.
!macro scProgressEnd
  !insertmacro scGroundDown
!macroend

!macro scSwap SLOT IMAGE
  ${If} $scBtn${SLOT} != 0
    SendMessage $scBtn${SLOT} ${STM_SETIMAGE} ${IMAGE_BITMAP} $sc${IMAGE}${SLOT}
  ${EndIf}
!macroend

!macro scIsHot SLOT
  ${If} $scBtn${SLOT} != 0
  ${AndIf} $2 == $scBtn${SLOT}
    StrCpy $3 ${SLOT}
  ${EndIf}
!macroend

!macro scSetupFunctions UN

  ; A PNG unpacked into $PLUGINSDIR, as a GDI bitmap (0 if it couldn't be read).
  Function ${UN}scLoadPng
    Exch $0
    Push $1
    Push $2
    System::Call 'gdiplus::GdipCreateBitmapFromFile(w r0, *p .r1)i.r2'
    ${If} $2 == 0
      System::Call 'gdiplus::GdipCreateHBITMAPFromBitmap(p r1, *p .r0, i 0xFF000000)i.r2'
      System::Call 'gdiplus::GdipDisposeImage(p r1)'
      ${If} $2 != 0
        StrCpy $0 0
      ${EndIf}
    ${Else}
      StrCpy $0 0
    ${EndIf}
    Pop $2
    Pop $1
    Exch $0
  FunctionEnd

  Function ${UN}scGuiInit
    ; The scale: the largest of Windows' steps at or under the screen's that still fits on it.
    System::Call 'user32::GetDC(p 0)p.r0'
    System::Call 'gdi32::GetDeviceCaps(p r0, i 88)i.r1'
    System::Call 'user32::ReleaseDC(p 0, p r0)'
    IntOp $1 $1 * 100
    IntOp $1 $1 / 96
    System::Call 'user32::GetSystemMetrics(i 0)i.r2'
    System::Call 'user32::GetSystemMetrics(i 1)i.r3'
    IntOp $2 $2 * 95
    IntOp $3 $3 * 90
    StrCpy $scScale 100
    ${ForEach} $4 300 125 - 25
      ${If} $scScale == 100
      ${AndIf} $4 <= $1
      ${AndIf} $4 != 225
      ${AndIf} $4 != 275
        IntOp $5 640 * $4
        IntOp $6 440 * $4
        ${If} $5 <= $2
        ${AndIf} $6 <= $3
          StrCpy $scScale $4
        ${EndIf}
      ${EndIf}
    ${Next}
    IntOp $scHair $scScale / 100

    ; Dark when Windows apps are dark.
    StrCpy $scTheme "light"
    ClearErrors
    ReadRegDWORD $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "AppsUseLightTheme"
    ${IfNot} ${Errors}
    ${AndIf} $0 == 0
      StrCpy $scTheme "dark"
    ${EndIf}

    InitPluginsDir
    !insertmacro scUnpackArt
    File "/oname=$PLUGINSDIR\sc-geist-regular.ttf" "${BUILD_RESOURCES_DIR}\setup\Geist-Regular.ttf"
    File "/oname=$PLUGINSDIR\sc-geist-semibold.ttf" "${BUILD_RESOURCES_DIR}\setup\Geist-SemiBold.ttf"
    ; FR_PRIVATE: only this process sees them, and nothing is installed.
    System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\sc-geist-regular.ttf", i 0x10, p 0)'
    System::Call 'gdi32::AddFontResourceExW(w "$PLUGINSDIR\sc-geist-semibold.ttf", i 0x10, p 0)'
    !insertmacro scFont $scFontTitle 28 600 "Geist SemiBold"
    !insertmacro scFont $scFontBody 14 400 "Geist"
    !insertmacro scFont $scFontRow 13 400 "Geist"
    !insertmacro scFont $scFontSmall 12 400 "Geist"

    ; GDI+ opens the PNGs.
    System::Call '*(i 1, p 0, i 0, i 0)p.r1'
    System::Call 'gdiplus::GdiplusStartup(*p .r2, p r1, p 0)i.r0'
    System::Free $1
    StrCpy $scGdip $2

    System::Call '*(i 0, i 0, i 0, i 0)p.r0'
    StrCpy $scPoint $0
    System::Call 'user32::LoadCursorW(p 0, i 32649)p.r0'
    StrCpy $scHand $0
    System::Call 'user32::LoadCursorW(p 0, i 32512)p.r0'
    StrCpy $scArrow $0
    StrCpy $scDown 0
    StrCpy $scHot 0

    ; No Windows frame: WS_POPUP | WS_CLIPCHILDREN | WS_SYSMENU | WS_MINIMIZEBOX, on the taskbar.
    System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -16, i 0x820A0000)'
    System::Call 'user32::SetWindowLongW(p $HWNDPARENT, i -20, i 0x00040000)'
    ; Windows 11 rounds the corners and draws the edge in our border colour; earlier ones get a
    ; drop shadow and a 1 px edge drawn here, with the page inside it.
    StrCpy $scInset 0
    ReadRegStr $0 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentBuildNumber"
    ${If} $0 >= 22000
      System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)'
      ${If} $scTheme == "dark"
        System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 34, *i 0x002E2E2E, i 4)'
      ${Else}
        System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 34, *i 0x00E4E4E4, i 4)'
      ${EndIf}
    ${Else}
      StrCpy $scInset 1
    ${EndIf}
    System::Call 'user32::GetClassLongW(p $HWNDPARENT, i -26)i.r0'
    IntOp $0 $0 | 0x00020000
    System::Call 'user32::SetClassLongW(p $HWNDPARENT, i -26, i r0)'

    ; 640 by 440 at the scale, in the middle of the work area.
    !insertmacro scPx $5 640
    !insertmacro scPx $6 440
    System::Call '*(i 0, i 0, i 0, i 0)p.r0'
    System::Call 'user32::SystemParametersInfoW(i 0x30, i 0, p r0, i 0)'
    System::Call '*$0(i .r1, i .r2, i .r3, i .r4)'
    System::Free $0
    IntOp $3 $3 - $1
    IntOp $3 $3 - $5
    IntOp $3 $3 / 2
    IntOp $1 $1 + $3
    IntOp $4 $4 - $2
    IntOp $4 $4 - $6
    IntOp $4 $4 / 2
    IntOp $2 $2 + $4
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i r1, i r2, i r5, i r6, i 0x34)'

    ; The wizard's own parts go: header, branding, lines. Its buttons move out of sight but keep
    ; working for Enter, Escape and screen readers.
    ${ForEach} $0 1028 1046 + 1
      GetDlgItem $1 $HWNDPARENT $0
      ShowWindow $1 ${SW_HIDE}
    ${Next}
    GetDlgItem $1 $HWNDPARENT 1256
    ShowWindow $1 ${SW_HIDE}
    ${ForEach} $0 1 3 + 1
      GetDlgItem $1 $HWNDPARENT $0
      System::Call 'user32::SetWindowPos(p r1, p 0, i -4000, i -4000, i 0, i 0, i 0x15)'
    ${Next}
    ; The page area fills the window, inside the edge when there is one.
    IntOp $3 $scInset * 2
    IntOp $3 $5 - $3
    IntOp $4 $scInset * 2
    IntOp $4 $6 - $4
    GetDlgItem $1 $HWNDPARENT 1018
    ShowWindow $1 ${SW_SHOW}
    System::Call 'user32::SetWindowPos(p r1, p 0, i $scInset, i $scInset, i r3, i r4, i 0x14)'
    ${If} $scInset == 1
      IntOp $7 $6 - 1
      IntOp $8 $5 - 1
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x50000000, i 0, i 0, i r5, i 1, p $HWNDPARENT, p 0, p 0, p 0)p.r0'
      !insertmacro scColor $0 line
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x50000000, i 0, i r7, i r5, i 1, p $HWNDPARENT, p 0, p 0, p 0)p.r0'
      !insertmacro scColor $0 line
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x50000000, i 0, i 0, i 1, i r6, p $HWNDPARENT, p 0, p 0, p 0)p.r0'
      !insertmacro scColor $0 line
      System::Call 'user32::CreateWindowExW(i 0, w "STATIC", w "", i 0x50000000, i r8, i 0, i 1, i r6, p $HWNDPARENT, p 0, p 0, p 0)p.r0'
      !insertmacro scColor $0 line
    ${EndIf}
  FunctionEnd

  Function ${UN}scGuiEnd
    System::Call 'gdiplus::GdiplusShutdown(p $scGdip)'
    System::Free $scPoint
    ; Let the fonts go, so $PLUGINSDIR can be deleted.
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\sc-geist-regular.ttf", i 0x10, p 0)'
    System::Call 'gdi32::RemoveFontResourceExW(w "$PLUGINSDIR\sc-geist-semibold.ttf", i 0x10, p 0)'
  FunctionEnd

  ; Under the pointer, a button shows its hover picture and the hand. Pressing the left button
  ; anywhere else on the window moves the window.
  Function ${UN}scTimer
    System::Call 'user32::GetCursorPos(p $scPoint)'
    System::Call '*$scPoint(i .r0, i .r1)'
    System::Call 'user32::WindowFromPoint(i r0, i r1)p.r2'
    StrCpy $3 0
    !insertmacro scIsHot 1
    !insertmacro scIsHot 2
    !insertmacro scIsHot 3
    !insertmacro scIsHot 4
    ${If} $3 != $scHot
      ${Switch} $scHot
        ${Case} 1
          !insertmacro scSwap 1 Img
          ${Break}
        ${Case} 2
          !insertmacro scSwap 2 Img
          ${Break}
        ${Case} 3
          !insertmacro scSwap 3 Img
          ${Break}
        ${Case} 4
          !insertmacro scSwap 4 Img
          ${Break}
      ${EndSwitch}
      ${Switch} $3
        ${Case} 1
          !insertmacro scSwap 1 Hov
          ${Break}
        ${Case} 2
          !insertmacro scSwap 2 Hov
          ${Break}
        ${Case} 3
          !insertmacro scSwap 3 Hov
          ${Break}
        ${Case} 4
          !insertmacro scSwap 4 Hov
          ${Break}
      ${EndSwitch}
      ; Every STATIC shares one class pointer, so it is the hand only while one of ours is under it.
      ${If} $3 == 0
        System::Call 'user32::SetClassLongW(p $scBtn3, i -12, p $scArrow)'
        System::Call 'user32::SetCursor(p $scArrow)'
      ${Else}
        System::Call 'user32::SetClassLongW(p $scBtn3, i -12, p $scHand)'
        System::Call 'user32::SetCursor(p $scHand)'
      ${EndIf}
      StrCpy $scHot $3
    ${EndIf}

    System::Call 'user32::GetAsyncKeyState(i 1)i.r4'
    IntOp $4 $4 & 0x8000
    ${If} $4 == 0
      StrCpy $scDown 0
    ${ElseIf} $scDown == 0
      StrCpy $scDown 1
      System::Call 'user32::GetAncestor(p r2, i 2)p.r5'
      ${If} $3 == 0
      ${AndIf} $5 == $HWNDPARENT
        ${NSD_KillTimer} ${UN}scTimer
        System::Call 'user32::ReleaseCapture()'
        SendMessage $HWNDPARENT 0x00A1 2 0
        StrCpy $scDown 0
        ${NSD_CreateTimer} ${UN}scTimer 40
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; The folder in Geist, unless it has letters Geist doesn't have: then in Windows' own font.
  Function ${UN}scPathFont
    System::Call 'user32::GetDC(p $scPath)p.r0'
    System::Call 'gdi32::SelectObject(p r0, p $scFontRow)p.r1'
    StrCpy $9 $INSTDIR
    StrLen $2 $9
    IntOp $3 $2 * 2
    IntOp $3 $3 + 2
    System::Alloc $3
    Pop $3
    System::Call 'gdi32::GetGlyphIndicesW(p r0, w r9, i r2, p r3, i 1)'
    StrCpy $5 0
    StrCpy $6 0
    ${DoWhile} $6 < $2
      IntOp $7 $6 * 2
      IntOp $7 $3 + $7
      System::Call '*$7(&i2 .r8)'
      IntOp $8 $8 & 0xFFFF
      ${If} $8 == 65535
        StrCpy $5 1
      ${EndIf}
      IntOp $6 $6 + 1
    ${Loop}
    System::Free $3
    System::Call 'gdi32::SelectObject(p r0, p r1)'
    System::Call 'user32::ReleaseDC(p $scPath, p r0)'
    ${If} $5 == 1
      !insertmacro scFont $0 13 400 "Segoe UI"
      SendMessage $scPath ${WM_SETFONT} $0 1
    ${EndIf}
  FunctionEnd

  Function ${UN}scNext
    Pop $0
    SendMessage $HWNDPARENT 0x408 1 0
  FunctionEnd

  Function ${UN}scCancel
    Pop $0
    System::Call 'user32::PostMessageW(p $HWNDPARENT, i 0x111, i 2, i 0)'
  FunctionEnd
!macroend

!ifndef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_GUIINIT scGuiInit
  !insertmacro scSetupFunctions ""
  Var scUpdate
  ; The folder chosen with Change. The install-mode step after the first page sets $INSTDIR back to
  ; the default, so installing puts this one back (scProgress runs before any file is written).
  Var scFolder

  Function .onGUIEnd
    Call scGuiEnd
  FunctionEnd

  ; Installs for this person alone (no administrator), unless scTerra is already there for everyone.
  !macro customInstallMode
    ${If} $hasPerMachineInstallation == "1"
      StrCpy $isForceMachineInstall "1"
    ${Else}
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
  !macroend

  Function scChange
    Pop $0
    nsDialogs::SelectFolderDialog "Choose where to install scTerra" "$INSTDIR"
    Pop $0
    ${If} $0 != "error"
    ${AndIf} $0 != ""
      ; As electron-builder's own folder page does: always into a folder of scTerra's own.
      StrCpy $1 $0 "" -8
      ${If} $1 != "\scTerra"
        StrCpy $1 $0 1 -1
        ${If} $1 == "\"
          StrCpy $0 $0 -1
        ${EndIf}
        StrCpy $0 "$0\scTerra"
      ${EndIf}
      StrCpy $INSTDIR $0
      StrCpy $scFolder $0
      SendMessage $scPath ${WM_SETFONT} $scFontRow 0
      SendMessage $scPath ${WM_SETTEXT} 0 "STR:$INSTDIR"
      Call scPathFont
    ${EndIf}
  FunctionEnd

  Function scWelcome
    ; Updates started from the app (--updated) go straight to installing. electron-builder's own
    ; ${isUpdated} needs its StdUtils plugin, which isn't declared yet where this file is read.
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "--updated" $1
    ${IfNot} ${Errors}
      Abort
    ${EndIf}
    ; An install over one that's there already is an update.
    StrCpy $scUpdate 0
    ${If} ${FileExists} "$INSTDIR\${PRODUCT_FILENAME}.exe"
      StrCpy $scUpdate 1
    ${EndIf}
    !insertmacro scPageStart "" scCancel
    ${If} $scUpdate == 1
      !insertmacro scTitle "Update scTerra" "This version replaces the one you have. Your bookmarks, passwords and tabs stay as they are."
      !insertmacro scInstallRows "" "Installed in" 440
      !insertmacro scButtons "" update scNext cancel scCancel
      !insertmacro scPageShow "" "Update"
    ${Else}
      !insertmacro scTitle "Install scTerra" "A fast, private browser with AI built in. It takes about a minute."
      !insertmacro scInstallRows "" "Installs to" 372
      !insertmacro scPx $R0 600
      !insertmacro scButton "" 4 change $R0 213 scChange
      !insertmacro scButtons "" install scNext cancel scCancel
      !insertmacro scPageShow "" "Install"
    ${EndIf}
  FunctionEnd

  Function scProgress
    ${If} $scFolder != ""
      StrCpy $INSTDIR $scFolder
    ${EndIf}
    ${If} $scUpdate == 1
      !insertmacro scProgressPage "" "Updating scTerra" "This takes about a minute. Your bookmarks, passwords and tabs stay as they are."
      !insertmacro scInstallRows "" "Installed in" 440
    ${Else}
      !insertmacro scProgressPage "" "Installing scTerra" "This takes about a minute."
      !insertmacro scInstallRows "" "Installs to" 440
    ${EndIf}
    !insertmacro scProgressEnd
  FunctionEnd

  Function scDone
    !insertmacro scPageStart "" scNext
    ${If} $scUpdate == 1
      !insertmacro scDoneTitle "" "scTerra is up to date" "Version ${VERSION} is installed. Open it to carry on where you left off."
    ${Else}
      !insertmacro scDoneTitle "" "scTerra is ready" "Find it in your Start menu and on your desktop. When it opens, you can bring your bookmarks and passwords over from another browser."
    ${EndIf}
    !insertmacro scInstallRows "" "Installed in" 440
    !insertmacro scButtons "" open scOpen done scNext
    !insertmacro scPageShow "" "Open scTerra"
  FunctionEnd

  !macro customWelcomePage
    Page custom scWelcome
  !macroend

  !macro customPageAfterChangeDir
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW scProgress
  !macroend

  !macro customFinishPage
    ; Opens scTerra as the person (not as administrator, if setup was raised), as electron-builder's
    ; own finish page does. Defined here, where its StdUtils plugin is known.
    Function scOpen
      Pop $0
      HideWindow
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
      SendMessage $HWNDPARENT 0x408 1 0
    FunctionEnd

    Page custom scDone
  !macroend
!else
  !define MUI_CUSTOMFUNCTION_UNGUIINIT un.scGuiInit
  !insertmacro scSetupFunctions "un."

  Function un.onGUIEnd
    Call un.scGuiEnd
  FunctionEnd

  Function un.scWelcome
    !insertmacro scPageStart "un." un.scCancel
    !insertmacro scTitle "Remove scTerra" "This removes the app from this computer. Your profile stays, so installing it again brings everything back."
    !insertmacro scRemoveRows "un."
    !insertmacro scButtons "un." remove un.scNext cancel un.scCancel
    !insertmacro scPageShow "un." "Remove"
  FunctionEnd

  Function un.scProgress
    !insertmacro scProgressPage "un." "Removing scTerra" "This takes a few seconds."
    !insertmacro scRemoveRows "un."
    !insertmacro scProgressEnd
  FunctionEnd

  Function un.scDone
    !insertmacro scPageStart "un." un.scNext
    !insertmacro scDoneTitle "un." "scTerra is removed" "Your profile is still on this computer, so installing scTerra again brings back your bookmarks, history and passwords."
    !insertmacro scPx $R0 600
    !insertmacro scButton "un." 1 finish $R0 372 un.scNext
    !insertmacro scPageShow "un." "Close"
  FunctionEnd

  Function un.scSkip
    Abort
  FunctionEnd

  !macro customUnWelcomePage
    UninstPage custom un.scWelcome
    !define MUI_PAGE_CUSTOMFUNCTION_SHOW un.scProgress
  !macroend

  !macro customUninstallPage
    UninstPage custom un.scDone
    !define MUI_PAGE_CUSTOMFUNCTION_PRE un.scSkip
  !macroend
!endif

; scTerra lists itself as a browser in Windows' Default apps, under the person's own key (1.1.6,
; aiBonus.ts). Removing scTerra takes that away too, but an update keeps it, or Windows would
; forget that scTerra was the default.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "scTerra"
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\scTerra"
    DeleteRegKey HKCU "Software\Classes\scTerraURL"
    DeleteRegKey HKCU "Software\Classes\scTerraHTML"
    ; Remember admin rights (1.1.6, windowsAdmin.ts): only the helper's own task may take itself away,
    ; so it's asked to, the way scTerra asks it. The request is {"verb":"remove","run":"0...0"} in base64.
    Push $0
    ReadRegStr $0 HKCU "Software\scTerra\AdminHelper" "Task"
    ${if} $0 != ""
      WriteRegStr HKCU "Software\scTerra\AdminHelper" "Request" "eyJ2ZXJiIjoicmVtb3ZlIiwicnVuIjoiMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAifQ=="
      ExecWait '"$SYSDIR\schtasks.exe" /run /tn "$0"'
    ${endIf}
    Pop $0
  ${endIf}
!macroend
