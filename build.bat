@echo off
setlocal
cd /d "%~dp0"

set "PYTHON=python"
if exist ".venv\Scripts\python.exe" set "PYTHON=.venv\Scripts\python.exe"
%PYTHON% -c "import sys" >nul 2>nul
if errorlevel 1 set "PYTHON=python"

for /f "delims=" %%I in ('%PYTHON% -c "import sys; print(sys.base_prefix)"') do set "PY_BASE=%%I"
if defined PY_BASE set "PATH=%PY_BASE%;%PY_BASE%\Library\bin;%PY_BASE%\DLLs;%PATH%"

if not exist "frontend\node_modules" call npm --prefix frontend install
if not exist "desktop\node_modules" call npm --prefix desktop install
call npm --prefix frontend run build
if errorlevel 1 exit /b 1

if exist "dist\backend_build" rmdir /S /Q "dist\backend_build"
if exist "dist\backend" rmdir /S /Q "dist\backend"
mkdir "build\backend" >nul 2>nul
%PYTHON% -m PyInstaller --noconfirm --clean --onedir --console --name ITM --icon "%CD%\icon.ico" --collect-submodules itm --distpath dist/backend_build --workpath build/backend --specpath build/backend itm_entry.py
if errorlevel 1 exit /b 1

mkdir "dist\backend" >nul 2>nul
copy /Y "dist\backend_build\ITM\ITM.exe" "dist\backend\itm-backend.exe" >nul
xcopy /E /I /Y "dist\backend_build\ITM\_internal" "dist\backend\_internal" >nul
rmdir /S /Q "dist\backend_build"

node desktop\package-portable.cjs
if errorlevel 1 exit /b 1
%PYTHON% desktop\patch-exe.py "dist\selfuse\ITM.exe" "icon.ico"
if errorlevel 1 exit /b 1
rmdir /S /Q "dist\backend"
echo Desktop build complete: dist\selfuse\ITM.exe
