@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul

title Kettu Windows Builder
cd /d "%~dp0"

set "VERSION="
set "SKIP_TYPECHECK=0"
set "SKIP_OPTIONAL=0"
set "OPEN_DIST=0"
set "ORIG_VERSION="

:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--skip-typecheck" (
    set "SKIP_TYPECHECK=1"
    shift
    goto parse_args
)
if /I "%~1"=="--skip-optional" (
    set "SKIP_OPTIONAL=1"
    shift
    goto parse_args
)
if /I "%~1"=="--open" (
    set "OPEN_DIST=1"
    shift
    goto parse_args
)
if /I "%~1"=="--version" (
    set "VERSION=%~2"
    shift
    shift
    goto parse_args
)
if "%VERSION%"=="" set "VERSION=%~1"
shift
goto parse_args

:args_done
echo ========================================
echo   Kettu Windows x64 Installer Builder
echo   Dir: %CD%
echo ========================================
echo.

:: 1. Check Node.js (>= 22.13) and pnpm
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js was not found in PATH. Install Node.js ^>= 22.13 first.
    goto fail
)
node -e "const [maj, min] = process.versions.node.split('.').map(Number); if (maj < 22 || (maj === 22 && min < 13)) process.exit(1);"
if errorlevel 1 (
    echo [ERROR] Kettu requires Node.js ^>= 22.13.
    goto fail
)

where pnpm >nul 2>nul
if errorlevel 1 (
    echo [INFO] Enabling pnpm via corepack...
    call corepack enable
    call corepack prepare pnpm@10.11.1 --activate
)
where pnpm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] pnpm is unavailable.
    goto fail
)

:: 2. Ensure dependencies exist
if not exist "node_modules\.modules.yaml" goto run_install
if not exist "node_modules\electron\dist\electron.exe" goto run_install
goto deps_ok

:run_install
echo [INFO] Installing dependencies ^(pnpm install^)...
call pnpm install
if errorlevel 1 goto fail

:deps_ok
echo [OK] Node dependencies ready.

:: 3. Fetch Windows runtime helpers
if "%SKIP_OPTIONAL%"=="0" (
    if not exist "resources\cua-driver\cua-driver.exe" (
        echo [INFO] Fetching cua-driver...
        call pnpm fetch:cua-driver
        if errorlevel 1 echo [WARN] Failed to fetch cua-driver; continuing without Computer Use.
    )
    if not exist "resources\remote-desktop\kettu-remote-desktop.exe" (
        echo [INFO] Fetching kettu-remote-desktop...
        call pnpm fetch:remote-desktop
        if errorlevel 1 echo [WARN] Failed to fetch kettu-remote-desktop; continuing without Remote Desktop host.
    )
    if not exist "out\helpers\scrcpy-server" (
        echo [INFO] Fetching device helpers...
        call pnpm fetch:device-helpers
        if errorlevel 1 echo [WARN] Failed to fetch device helpers; continuing without optional helpers.
    )
)

:: 4. Set package version temporarily for packaging (restored after build)
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set "ORIG_VERSION=%%v"
if "%VERSION%"=="" (
    if "%ORIG_VERSION%"=="0.0.0" (
        set "VERSION=0.1.0-local"
    ) else (
        set "VERSION=%ORIG_VERSION%"
    )
)
:: Strip leading v if user passed v0.1.2
if /I "%VERSION:~0,1%"=="v" set "VERSION=%VERSION:~1%"

echo [INFO] Target installer version: %VERSION%
if not "%VERSION%"=="%ORIG_VERSION%" (
    call npm pkg set "version=%VERSION%"
    if errorlevel 1 goto fail
)

:: 5. Build main, preload, renderer, daemon, web, viewers
set "MAIN_VITE_UPDATE_MODE=install"
set "NODE_OPTIONS=--max-old-space-size=8192"
set "CSC_IDENTITY_AUTO_DISCOVERY=false"

echo.
if "%SKIP_TYPECHECK%"=="1" (
    echo [INFO] Building bundles without full typecheck ^(pnpm build:only^)...
    call pnpm build:only
) else (
    echo [INFO] Typechecking and building bundles ^(pnpm build^)...
    call pnpm build
)
if errorlevel 1 goto restore_fail

:: 6. Package Windows x64 NSIS setup.exe
echo.
echo [INFO] Packaging Windows x64 installer ^(electron-builder --win --x64^)...
call pnpm exec electron-builder --win --x64 --publish never
if errorlevel 1 goto restore_fail

:: Restore original package.json version so git stays clean
if not "%VERSION%"=="%ORIG_VERSION%" (
    call npm pkg set "version=%ORIG_VERSION%" >nul
)

echo.
echo ========================================
echo   Build Complete!
echo ========================================
for %%f in ("dist\*setup.exe") do echo   Installer : %%~ff
if exist "dist\win-unpacked\Kettu.exe" echo   Portable  : %CD%\dist\win-unpacked\Kettu.exe
echo.

if "%OPEN_DIST%"=="1" start "" explorer "%CD%\dist"
pause
exit /b 0

:restore_fail
if not "%ORIG_VERSION%"=="" (
    if not "%VERSION%"=="%ORIG_VERSION%" (
        call npm pkg set "version=%ORIG_VERSION%" >nul
    )
)

:fail
echo.
echo [ERROR] Windows build failed.
pause
exit /b 1
