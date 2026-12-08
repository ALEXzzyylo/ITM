from __future__ import annotations

import sys
from pathlib import Path

from PyInstaller.utils.win32.icon import CopyIcons_FromIco
from PyInstaller.utils.win32.versioninfo import load_version_info_from_text_file, write_version_info_to_executable


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: patch-exe.py EXE ICON")
    exe = Path(sys.argv[1]).resolve()
    icon = Path(sys.argv[2]).resolve()
    version_file = Path(__file__).with_name("version_info.txt")
    if not exe.is_file() or not icon.is_file():
        raise SystemExit("EXE or icon file is missing")
    CopyIcons_FromIco(str(exe), [str(icon)])
    info = load_version_info_from_text_file(str(version_file))
    write_version_info_to_executable(str(exe), info)


if __name__ == "__main__":
    main()
