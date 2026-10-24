@echo off
rem Starts the locating service and starts it again whenever it stops, so it outlives whatever
rem window or session launched it. Double-click this file and leave its window open.
rem
rem It looks for the Firebase service-account key next to this file (the *-firebase-adminsdk-*.json
rem file from the Firebase console; git ignores it). Set DRY_RUN=1 before running to go without
rem Firestore.

setlocal
cd /d "%~dp0"

if not defined GOOGLE_APPLICATION_CREDENTIALS (
  for %%f in ("%~dp0*-firebase-adminsdk-*.json") do set "GOOGLE_APPLICATION_CREDENTIALS=%%~ff"
)
if not defined GOOGLE_APPLICATION_CREDENTIALS if not "%DRY_RUN%"=="1" (
  echo No service-account key found next to this file, and DRY_RUN is not set.
  echo Put the *-firebase-adminsdk-*.json file here, or set GOOGLE_APPLICATION_CREDENTIALS.
  pause
  exit /b 1
)

rem The laptop must not sleep while it is the locating service (mains and battery).
powercfg /change standby-timeout-ac 0 >nul 2>&1
powercfg /change standby-timeout-dc 0 >nul 2>&1

if not exist node_modules (
  echo Installing the service's packages...
  call npm install
)

:loop
echo [%date% %time%] starting the locating service
rem "dev" restarts the service by itself whenever its code changes, so a fix never needs this window closed.
call npm run dev
echo [%date% %time%] the service stopped (exit code %errorlevel%); starting again in 3 s. Close this window to stop.
timeout /t 3 /nobreak >nul
goto loop
