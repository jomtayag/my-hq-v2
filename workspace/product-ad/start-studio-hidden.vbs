' Starts Product Ad Studio with no window (http://localhost:5190). Log: web\studio.log
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run "cmd /c studio-loop.cmd", 0, False
