"""Publie la marketplace en archives, pour installer sans git.

Zippe chaque plugin déclaré dans .claude-plugin/marketplace.json vers dist/<nom>.zip,
puis écrit dist/marketplace.json, où chaque plugin pointe vers son zip (source « archive »,
avec son sha256). GitHub sert ces fichiers en HTTPS :

    claude plugin marketplace add https://raw.githubusercontent.com/lair2r1n/claude-toolbox/main/dist/marketplace.json

Le zip est déterministe (fichiers triés, date fixe) : sans changement de source, le sha256
ne bouge pas et les clients ne voient pas de fausse mise à jour.

    python3 scripts/build_dist.py          # reconstruit dist/
    python3 scripts/build_dist.py --check  # échoue si dist/ n'est pas à jour
"""

import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
URL_BASE = "https://raw.githubusercontent.com/lair2r1n/claude-toolbox/main/dist"
FIXED_DATE = (1980, 1, 1, 0, 0, 0)

# Fichiers de développement, inutiles une fois installé.
EXCLUDED_DIRS = {"tests", "node_modules", "__pycache__"}
EXCLUDED_NAMES = {".DS_Store", "tsconfig.json"}


def is_shipped(relative: str) -> bool:
    parts = relative.split("/")
    return not (EXCLUDED_DIRS.intersection(parts[:-1]) or parts[-1] in EXCLUDED_NAMES)


def zip_bytes(plugin: Path) -> bytes:
    files = sorted(
        p for p in plugin.rglob("*") if p.is_file() and is_shipped(p.relative_to(plugin).as_posix())
    )
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in files:
            info = zipfile.ZipInfo(path.relative_to(plugin).as_posix(), FIXED_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o755 if path.suffix == ".sh" else 0o644) << 16
            archive.writestr(info, path.read_bytes())
    return buffer.getvalue()


def build() -> dict[str, bytes]:
    """Le contenu attendu de dist/, fichier par fichier."""
    source = json.loads((ROOT / ".claude-plugin" / "marketplace.json").read_text())
    out: dict[str, bytes] = {}
    plugins = []
    for entry in source["plugins"]:
        name = entry["name"]
        data = zip_bytes(ROOT / entry["source"])
        out[f"{name}.zip"] = data
        manifest = json.loads((ROOT / entry["source"] / ".claude-plugin" / "plugin.json").read_text())
        plugins.append({
            **{k: v for k, v in entry.items() if k != "source"},
            "version": manifest.get("version"),
            "source": {"source": "archive", "url": f"{URL_BASE}/{name}.zip", "sha256": hashlib.sha256(data).hexdigest()},
        })
    marketplace = {**{k: v for k, v in source.items() if k != "plugins"}, "plugins": plugins}
    out["marketplace.json"] = (json.dumps(marketplace, ensure_ascii=False, indent=2) + "\n").encode()
    return out


def main() -> int:
    expected = build()
    if "--check" in sys.argv:
        current = {p.name: p.read_bytes() for p in DIST.glob("*")} if DIST.exists() else {}
        if current != expected:
            print("✗  dist/ n'est pas à jour : lancer python3 scripts/build_dist.py")
            return 1
        print("✓  dist/ est à jour")
        return 0
    DIST.mkdir(exist_ok=True)
    for stale in DIST.glob("*"):
        if stale.name not in expected:
            stale.unlink()
    for name, data in expected.items():
        (DIST / name).write_bytes(data)
        print(f"✓  dist/{name} ({len(data) // 1024} Ko)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
