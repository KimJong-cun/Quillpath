Option Explicit

Dim word, doc, failure, pages, updateLinks
On Error Resume Next
Set word = CreateObject("Word.Application")
If Err.Number <> 0 Then WScript.Quit 2
word.Visible = False
word.DisplayAlerts = 0
word.AutomationSecurity = 3
updateLinks = word.Options.UpdateLinksAtOpen
word.Options.UpdateLinksAtOpen = False
If Err.Number <> 0 Then
    word.Quit 0
    WScript.Quit 3
End If
Set doc = word.Documents.Open(WScript.Arguments(0), False, True, False)
failure = Err.Number
If failure = 0 Then
    doc.Repaginate
    pages = doc.ComputeStatistics(2)
    doc.ExportAsFixedFormat WScript.Arguments(1), 17
    failure = Err.Number
    doc.Close 0
End If
word.Options.UpdateLinksAtOpen = updateLinks
word.Quit 0
If failure <> 0 Then WScript.Quit 3
WScript.Echo pages
