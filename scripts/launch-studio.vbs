' AI Reel Studio launcher: starts the studio server in the background (if it is not already running)
' and opens it in its own app window (Edge or Chrome app mode, no tabs or address bar).
Option Explicit
Dim sh, fso, root, url, i, edge, chrome, browser
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
url = "http://localhost:7777/"

Function IsUp()
  Dim http
  IsUp = False
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1000, 1000, 1000, 1000
  http.Open "GET", url & "healthz", False
  http.Send
  If Err.Number = 0 Then If http.Status = 200 Then IsUp = True
  On Error GoTo 0
End Function

If Not IsUp() Then
  sh.CurrentDirectory = root
  sh.Run "cmd /c node server\server.mjs >> """ & root & "\studio.log"" 2>&1", 0, False
  For i = 1 To 60
    WScript.Sleep 500
    If IsUp() Then Exit For
  Next
  If Not IsUp() Then
    MsgBox "AI Reel Studio could not start. Is Node.js installed? See studio.log in:" & vbCrLf & root, vbExclamation, "AI Reel Studio"
    WScript.Quit 1
  End If
End If

edge = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
chrome = sh.ExpandEnvironmentStrings("%ProgramFiles%") & "\Google\Chrome\Application\chrome.exe"
If fso.FileExists(edge) Then
  browser = edge
ElseIf fso.FileExists(chrome) Then
  browser = chrome
End If
If browser <> "" Then
  sh.Run """" & browser & """ --app=" & url & " --window-size=1500,920", 1, False
Else
  sh.Run url, 1, False
End If
