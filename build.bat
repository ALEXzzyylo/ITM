@echo off
set "PYTHON=python"
if exist ".venv\Scripts\python.exe" set "PYTHON=.venv\Scripts\python.exe"
%PYTHON% -m pip install -e .[dev]
%PYTHON% -m PyInstaller --noconfirm --clean --onefile --windowed --name ITM --icon icon.ico --add-data "src/itm/static;itm/static" --distpath dist/selfuse --workpath build/ITM_selfuse itm_entry.py
copy /Y icon.ico dist\selfuse\ITM.ico >nul
if not exist dist\selfuse\ITM_vanilla_resources.zip if exist dist\release\ITM_vanilla_resources.zip copy /Y dist\release\ITM_vanilla_resources.zip dist\selfuse\ITM_vanilla_resources.zip >nul
if exist dist\selfuse\locales rmdir /S /Q dist\selfuse\locales
xcopy /E /I /Y src\itm\static\locales dist\selfuse\locales >nul
echo Self-use build: dist\selfuse\ITM.exe
