@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

title Kettu Launcher
cd /d "%~dp0"

set "CHECK_ONLY=0"
set "SKIP_OPTIONAL=0"
set "FORCE_INSTALL=0"

:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--check-only" set "CHECK_ONLY=1"
if /I "%~1"=="--skip-optional" set "SKIP_OPTIONAL=1"
if /I "%~1"=="--reinstall" set "FORCE_INSTALL=1"
shift
goto parse_args

:args_done
echo ========================================
echo   Kettu Desktop Workbench Launcher
echo   Dir: %CD%
echo ========================================
echo.

:: 1. Check Node.js (>= 22.13)
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js was not found in PATH.
    echo         Please install Node.js ^>= 22.13 from https://nodejs.org/
    goto fail
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
node -e "const [maj, min] = process.versions.node.split('.').map(Number); if (maj < 22 || (maj === 22 && min < 13)) process.exit(1);"
if errorlevel 1 (
    echo [ERROR] Node.js %NODE_VER% is too old. Kettu requires Node.js ^>= 22.13.
    goto fail
)
echo [OK] Node.js %NODE_VER%

:: 2. Check pnpm (try activating via corepack if missing)
where pnpm >nul 2>nul
if errorlevel 1 (
    echo [INFO] pnpm not found in PATH. Trying to enable via corepack...
    where corepack >nul 2>nul
    if not errorlevel 1 (
        if "%CHECK_ONLY%"=="1" (
            echo [MISSING] pnpm (can be enabled with corepack)
            goto check_deps
        )
        call corepack enable
        call corepack prepare pnpm@10.11.1 --activate
    )
)

where pnpm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] pnpm is still unavailable.
    echo         Run "corepack enable" or "npm install -g pnpm@10.11.1" and try again.
    goto fail
)

for /f "delims=" %%v in ('pnpm -v') do set "PNPM_VER=%%v"
echo [OK] pnpm %PNPM_VER%

:check_deps
:: 3. Check npm dependencies & Electron binary
set "NEED_INSTALL=%FORCE_INSTALL%"
if not exist "node_modules\.modules.yaml" set "NEED_INSTALL=1"
if not exist "node_modules\electron\dist\electron.exe" set "NEED_INSTALL=1"
if not exist "node_modules\electron-vite\bin\electron-vite.js" set "NEED_INSTALL=1"

if "%NEED_INSTALL%"=="1" (
    if "%CHECK_ONLY%"=="1" (
        echo [MISSING] Node dependencies or Electron binary ^(run without --check-only to install^)
    ) else (
        echo.
        echo [INFO] Dependencies or Electron binary missing. Running "pnpm install"...
        call pnpm install
        if errorlevel 1 (
            echo [ERROR] "pnpm install" failed. Please check network/proxy settings and retry.
            goto fail
        )
        if not exist "node_modules\electron\dist\electron.exe" (
            echo [ERROR] Electron binary is still missing after install.
            goto fail
        )
        echo [OK] Dependencies installed.
    )
) else (
    echo [OK] Node dependencies and Electron binary are ready.
)

:: 4. Check optional runtime helpers (Computer Use & Remote Desktop)
if "%SKIP_OPTIONAL%"=="1" (
    echo [SKIP] Optional runtime helpers skipped ^(--skip-optional^).
    goto launch
)

if not exist "resources\cua-driver\cua-driver.exe" (
    if "%CHECK_ONLY%"=="1" (
        echo [MISSING] Optional: resources\cua-driver\cua-driver.exe ^(Computer Use^)
    ) else (
        echo.
        echo [INFO] Fetching Computer Use driver ^(cua-driver^)...
        call pnpm fetch:cua-driver
        if errorlevel 1 (
            echo [WARN] Failed to fetch cua-driver. Continuing without Computer Use.
        ) else (
            echo [OK] cua-driver ready.
        )
    )
) else (
    echo [OK] cua-driver is ready.
)

set "IS_X64=0"
if /I "%PROCESSOR_ARCHITECTURE%"=="AMD64" set "IS_X64=1"
if /I "%PROCESSOR_ARCHITEW6432%"=="AMD64" set "IS_X64=1"

if "%IS_X64%"=="1" (
    if not exist "resources\remote-desktop\kettu-remote-desktop.exe" (
        if "%CHECK_ONLY%"=="1" (
            echo [MISSING] Optional: resources\remote-desktop\kettu-remote-desktop.exe ^(Remote Desktop^)
        ) else (
            echo.
            echo [INFO] Fetching Remote Desktop helper ^(kettu-remote-desktop^)...
            call pnpm fetch:remote-desktop
            if errorlevel 1 (
                echo [WARN] Failed to fetch kettu-remote-desktop. Continuing without Remote Desktop host.
            ) else (
                echo [OK] kettu-remote-desktop ready.
            )
        )
    ) else (
        echo [OK] kettu-remote-desktop is ready.
    )
)

:launch
if "%CHECK_ONLY%"=="1" (
    echo.
    echo [DONE] Check complete. Run start-kettu.bat to install missing dependencies and launch Kettu.
    exit /b 0
)

echo.
echo [INFO] Starting Kettu ^(pnpm dev^)...
call pnpm dev
if errorlevel 1 (
    echo.
    echo [ERROR] Kettu exited with error code %ERRORLEVEL%.
    goto fail
)

exit /b 0

:fail
echo.
if not "%CHECK_ONLY%"=="1" pause
exit /b 1
