from __future__ import annotations

import hashlib
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "dist" / "selfuse"
TARGET = ROOT / "dist" / "release"
REQUIRED_FILES = ("ITM.exe", "resources/app/main.cjs", "resources/backend/itm-backend.exe")
REQUIRED_DIRS = ("resources/app/ui", "resources/locales", "resources/backend/_internal")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    missing = [name for name in REQUIRED_FILES if not (SOURCE / name).exists()]
    missing += [name for name in REQUIRED_DIRS if not (SOURCE / name).is_dir()]
    if missing:
        raise SystemExit(f"构建文件不完整：{', '.join(missing)}")

    staging = ROOT / "dist" / "release_staging"
    if staging.exists():
        shutil.rmtree(staging)
    shutil.copytree(SOURCE, staging, ignore=shutil.ignore_patterns("data", "default_app.asar"))

    if TARGET.exists():
        shutil.rmtree(TARGET)
    staging.replace(TARGET)

    for name in REQUIRED_FILES:
        path = TARGET / name
        print(f"{name}\t{path.stat().st_size} bytes\t{sha256(path)}")
    count = sum(1 for path in TARGET.rglob("*") if path.is_file())
    print(f"total\t{count} files")
    print(f"发布版已生成：{TARGET}")


if __name__ == "__main__":
    main()
