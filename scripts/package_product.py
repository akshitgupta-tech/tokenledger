#!/usr/bin/env python3
"""Package product/llm-cost-guardrail-kit into a clean zip ready for Polar.sh or Gumroad."""

from __future__ import annotations

import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KIT_DIR = ROOT / "product" / "llm-cost-guardrail-kit"
MODELS_JSON = ROOT / "site" / "data" / "models.json"
DIST_DIR = ROOT / "dist"
OUT_ZIP = DIST_DIR / "llm-cost-guardrail-kit-v1.0.zip"
ARCHIVE_PREFIX = "llm-cost-guardrail-kit-v1.0"


def main() -> int:
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    if OUT_ZIP.exists():
        OUT_ZIP.unlink()

    files_added: list[str] = []
    with zipfile.ZipFile(OUT_ZIP, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(KIT_DIR.rglob("*")):
            if path.is_dir():
                continue
            if "__pycache__" in path.parts or path.suffix == ".pyc":
                continue
            rel = path.relative_to(KIT_DIR)
            arcname = f"{ARCHIVE_PREFIX}/{rel.as_posix()}"
            zf.write(path, arcname)
            files_added.append(arcname)

        if MODELS_JSON.exists():
            arcname = f"{ARCHIVE_PREFIX}/pricing_snapshot.json"
            zf.write(MODELS_JSON, arcname)
            files_added.append(arcname)

    size_kb = OUT_ZIP.stat().st_size / 1024
    print(f"[package_product] Wrote {OUT_ZIP} ({size_kb:.1f} KB, {len(files_added)} files):")
    for f in files_added:
        print(f"  - {f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
