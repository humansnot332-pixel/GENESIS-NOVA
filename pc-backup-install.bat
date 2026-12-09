@echo off
rem =====================================================================
rem  Genesis Nova PC Backup - install (run once on the office PC)
rem  Keep this file and GenesisNovaBackup.ps1 in the folder where the backup
rem  should live, e.g. D:\GenesisNovaBackup  (or a folder inside Google Drive / OneDrive)
rem =====================================================================
cd /d "%~dp0"
if not exist "%~dp0GenesisNovaBackup.ps1" (
  echo GenesisNovaBackup.ps1 is folder mein nahi mili. Dono files ek hi folder mein rakho.
  pause
  exit /b 1
)
echo.
echo  [1/2] Pehla backup chal raha hai - pehli baar saari files aayengi, thoda time lagega ...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0GenesisNovaBackup.ps1" -Test
if errorlevel 1 (
  echo.
  echo  Backup poora nahi hua - upar ka ERROR dekho. Internet check karke ye file dobara chalao.
  pause
  exit /b 1
)
echo.
echo  [2/2] Har ghante apne aap chalne ke liye set kar rahe hain ...
schtasks /Create /F /SC HOURLY /TN "Genesis Nova Backup" /TR "powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \"%~dp0GenesisNovaBackup.ps1\""
if errorlevel 1 (
  echo  Schedule set nahi hua - is file pe Right click ^> Run as administrator karke dobara chalao.
  pause
  exit /b 1
)
echo.
echo  Ho gaya! Ab har ghante CRM ka naya data aur nayi files is folder mein apne aap aayengi.
echo  PC on rahega tabhi backup hoga. Status: CRM ^> Company ^> Backup.
echo  (Band karna ho: Task Scheduler ^> "Genesis Nova Backup" ^> Delete)
echo.
pause
