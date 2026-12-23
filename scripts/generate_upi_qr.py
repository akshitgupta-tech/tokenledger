#!/usr/bin/env python3
"""Generate and decode-verify static UPI SVG QR codes from config/monetization.json.

Uses `qrencode` to produce crisp local SVGs (CSP-safe, zero third-party image calls)
and `zbarimg` to round-trip verify that every generated QR decodes byte-for-byte
to its exact NPCI `upi://pay?...` URI.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tempfile
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MONETIZATION_PATH = ROOT / "config" / "monetization.json"
ASSETS_DIR = ROOT / "site" / "assets"
VPA_RE = re.compile(r"^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$")


def build_upi_uri(vpa: str, payee_name: str, note: str, amount: int | None = None) -> str:
    if not VPA_RE.fullmatch(vpa):
        raise ValueError(f"Invalid UPI VPA format: {vpa!r}")
    parts = [
        f"pa={vpa}",
        f"pn={urllib.parse.quote(payee_name)}",
    ]
    if amount is not None and amount > 0:
        parts.append(f"am={int(amount)}")
    parts.append("cu=INR")
    parts.append(f"tn={urllib.parse.quote(note)}")
    return "upi://pay?" + "&".join(parts)


def main() -> int:
    mon = json.loads(MONETIZATION_PATH.read_text(encoding="utf-8"))
    upi = mon.get("upi") or {}
    if not upi.get("enabled"):
        print("[generate_upi_qr] UPI is disabled in config/monetization.json; skipping.")
        return 0

    vpa = str(upi["vpa"]).strip()
    payee_name = str(upi.get("payee_name", "Akshit Gupta")).strip()
    kit_price = int(upi.get("kit_price_inr", 299))
    presets = [int(p) for p in upi.get("support_presets_inr", [49, 99, 199])]

    targets: list[tuple[str, str]] = [
        ("upi-qr-any.svg", build_upi_uri(vpa, payee_name, "Support TokenLedger", None)),
    ]
    for amt in presets:
        targets.append(
            (f"upi-qr-{amt}.svg", build_upi_uri(vpa, payee_name, "Support TokenLedger", amt))
        )
    targets.append(
        (
            f"upi-qr-{kit_price}.svg",
            build_upi_uri(vpa, payee_name, "TokenLedger Python Kit", kit_price),
        )
    )

    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        for filename, uri in targets:
            svg_path = ASSETS_DIR / filename
            png_path = tmp / f"{filename}.png"

            subprocess.run(
                [
                    "qrencode",
                    "-t",
                    "SVG",
                    "-l",
                    "M",
                    "-m",
                    "2",
                    "--foreground=141517",
                    "--background=ffffff",
                    "-o",
                    str(svg_path),
                    uri,
                ],
                check=True,
            )
            subprocess.run(
                [
                    "qrencode",
                    "-t",
                    "PNG",
                    "-l",
                    "M",
                    "-m",
                    "4",
                    "-s",
                    "8",
                    "-o",
                    str(png_path),
                    uri,
                ],
                check=True,
            )
            decoded = subprocess.run(
                ["zbarimg", "--raw", "-q", str(png_path)],
                check=True,
                capture_output=True,
                text=True,
            ).stdout.strip()

            if decoded != uri:
                print(
                    f"[generate_upi_qr] ERROR: Round-trip mismatch for {filename}!\n"
                    f"  expected: {uri}\n"
                    f"  decoded:  {decoded}",
                    file=sys.stderr,
                )
                return 1
            print(f"[generate_upi_qr] OK {svg_path.relative_to(ROOT)} -> {decoded}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
