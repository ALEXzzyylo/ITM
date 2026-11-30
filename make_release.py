from __future__ import annotations

import hashlib
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "dist" / "selfuse"
TARGET = ROOT / "dist" / "release"
REQUIRED_FILES = ("ITM.exe",)
OPTIONAL_FILES = ("ITM.ico", "ITM_vanilla_resources.zip")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    missing = [name for name in REQUIRED_FILES if not (SOURCE / name).exists()]
    if missing:
        raise SystemExit(f"自用版文件不完整：{', '.join(missing)}")
    files = REQUIRED_FILES + tuple(name for name in OPTIONAL_FILES if (SOURCE / name).exists())
    answer = input("确认自用版已手动测试通过？输入 YES 继续：").strip().upper()
    if answer != "YES":
        raise SystemExit("已取消发布。")

    staging = ROOT / "dist" / "release_staging"
    if staging.exists():
        shutil.rmtree(staging)
    staging.mkdir(parents=True)
    for name in files:
        shutil.copy2(SOURCE / name, staging / name)

    if TARGET.exists():
        shutil.rmtree(TARGET)
    staging.replace(TARGET)

    for name in files:
        path = TARGET / name
        print(f"{name}\t{path.stat().st_size} bytes\t{sha256(path)}")
    print(f"发布版已生成：{TARGET}")


if __name__ == "__main__":
    main()
