Option Explicit

Const msoTrue = -1, msoFalse = 0, msoAutomationSecurityForceDisable = 3
Const ppAlertsNone = 1, ppFixedFormatTypePDF = 2, ppFixedFormatIntentScreen = 1
Const ppPrintHandoutVerticalFirst = 1, ppPrintOutputSlides = 1, ppPrintAll = 1

Dim powerpoint, deck, security, alerts, failure
On Error Resume Next
Set powerpoint = CreateObject("PowerPoint.Application")
If Err.Number <> 0 Then WScript.Quit 2

security = powerpoint.AutomationSecurity
alerts = powerpoint.DisplayAlerts
powerpoint.AutomationSecurity = msoAutomationSecurityForceDisable
powerpoint.DisplayAlerts = ppAlertsNone
If Err.Number = 0 Then
    Set deck = powerpoint.Presentations.Open(WScript.Arguments(0), msoTrue, msoFalse, msoFalse)
End If
failure = Err.Number
If failure = 0 Then
    deck.ExportAsFixedFormat WScript.Arguments(1), ppFixedFormatTypePDF, ppFixedFormatIntentScreen, _
        msoFalse, ppPrintHandoutVerticalFirst, ppPrintOutputSlides, msoTrue, Nothing, ppPrintAll
    failure = Err.Number
    deck.Close
End If
powerpoint.AutomationSecurity = security
powerpoint.DisplayAlerts = alerts
If powerpoint.Visible = msoFalse And powerpoint.Presentations.Count = 0 Then powerpoint.Quit
If failure <> 0 Then WScript.Quit 3
