@echo off
rem =====================================================================
rem  Genesis Tally Connector - install (run once on the PC that has TallyPrime)
rem  Keep this file and GenesisTallyConnector.ps1 in the same folder, e.g. C:\GenesisTally
rem =====================================================================
cd /d "%~dp0"
if not exist "%~dp0GenesisTallyConnector.ps1" (
  echo GenesisTallyConnector.ps1 is folder mein nahi mili. Dono files ek hi folder mein rakho.
  pause
  exit /b 1
)
echo.
echo  [1/2] Test sync chal raha hai - TallyPrime khula hona chahiye ...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0GenesisTallyConnector.ps1" -Test
if errorlevel 1 (
  echo.
  echo  Test nahi chala - upar ka ERROR dekho. Theek karke ye file dobara chalao.
  pause
  exit /b 1
)
echo.
echo  [2/2] Har 15 minute apne aap chalne ke liye set kar rahe hain ...
schtasks /Create /F /SC MINUTE /MO 15 /TN "Genesis Tally Connector" /TR "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%~dp0GenesisTallyConnector.ps1\""
if errorlevel 1 (
  echo  Schedule set nahi hua - is file pe Right click ^> Run as administrator karke dobara chalao.
  pause
  exit /b 1
)
echo.
echo  Ho gaya! Ab har 15 minute Tally ka data CRM mein apne aap jayega.
echo  (Band karna ho: Task Scheduler ^> "Genesis Tally Connector" ^> Delete)
echo.
pause
