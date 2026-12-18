!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW QuillpathProgress
!macroend

!ifndef BUILD_UNINSTALLER
Function QuillpathProgress
  ; The 7z plugin does not report a reliable overall percentage.
  FindWindow $0 "#32770" "" $HWNDPARENT
  GetDlgItem $1 $0 1004
  System::Call 'user32::GetWindowLongW(p r1, i -16) i.r2'
  IntOp $2 $2 | 0x8
  System::Call 'user32::SetWindowLongW(p r1, i -16, i r2)'
  SendMessage $1 0x40A 1 35
FunctionEnd
!endif
