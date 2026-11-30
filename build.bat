@echo off
python -m pip install -e .[dev]
python -m PyInstaller --noconfirm --clean --onefile --windowed --name ITM --icon icon.ico --add-data "src/itm/static;itm/static" --distpath dist/selfuse --workpath build/ITM_selfuse itm_entry.py
copy /Y icon.ico dist\selfuse\ITM.ico >nul
if not exist dist\selfuse\ITM_vanilla_resources.zip if exist dist\release\ITM_vanilla_resources.zip copy /Y dist\release\ITM_vanilla_resources.zip dist\selfuse\ITM_vanilla_resources.zip >nul
echo Self-use build: dist\selfuse\ITM.exe
