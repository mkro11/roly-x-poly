#!/usr/bin/env python3
"""
Bomb-safe, header-only reference map scanner (pure Pillow, no numpy).
Scans <refs>/sonic-maps/ and <refs>/ror-maps/ and writes <refs>/index.json.
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from PIL import Image

from references_common import resolve_references_dir

# Allow legitimately huge stitched 2D game maps without decompression-bomb failures.
Image.MAX_IMAGE_PIXELS = None

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff"}
SCAN_FOLDERS = ("sonic-maps", "ror-maps")


def scan_folder(base_dir: Path, folder_name: str) -> tuple[list[dict], list[dict]]:
    target = base_dir / folder_name
    entries: list[dict] = []
    errors: list[dict] = []
    if not target.exists():
        return entries, errors

    visited_dirs: set[tuple[int, int]] = set()
    for dirpath, dirnames, filenames in os.walk(target, followlinks=True):
        dirnames.sort()
        filenames.sort()
        try:
            st = os.stat(dirpath)
        except OSError as exc:
            errors.append({"path": dirpath, "error": str(exc)})
            dirnames[:] = []
            continue

        dir_key = (st.st_dev, st.st_ino)
        if dir_key in visited_dirs:
            dirnames[:] = []
            continue
        visited_dirs.add(dir_key)

        for fname in filenames:
            fpath = Path(dirpath) / fname
            if fpath.suffix.lower() not in IMAGE_EXTS:
                continue
            try:
                file_size = fpath.stat().st_size
                with Image.open(fpath) as im:
                    width, height = im.size
                rel_path = fpath.relative_to(base_dir).as_posix()
                aspect = round(width / height, 4) if height > 0 else 0.0
                entries.append(
                    {
                        "filename": fname,
                        "folder": folder_name,
                        "rel_path": rel_path,
                        "width": int(width),
                        "height": int(height),
                        "aspect_ratio": aspect,
                        "file_size_bytes": int(file_size),
                    }
                )
            except Exception as exc:  # pragma: no cover - corrupted file reporting
                errors.append({"path": str(fpath), "error": str(exc)})

    return entries, errors


def main() -> None:
    parser = argparse.ArgumentParser(description="Index local Sonic & Risk of Rain reference maps.")
    parser.add_argument(
        "--refs-dir",
        default=None,
        help="Optional override for references directory (defaults to worktree-safe lookup).",
    )
    args = parser.parse_args()

    refs_dir = resolve_references_dir(args.refs_dir)
    refs_dir.mkdir(parents=True, exist_ok=True)

    all_images: list[dict] = []
    all_errors: list[dict] = []
    counts: dict[str, int] = {}

    for folder_name in SCAN_FOLDERS:
        folder_path = refs_dir / folder_name
        if not folder_path.exists():
            print(f"Note: {folder_path} not present (0 images).")
            counts[folder_name] = 0
            continue
        entries, errors = scan_folder(refs_dir, folder_name)
        all_images.extend(entries)
        all_errors.extend(errors)
        counts[folder_name] = len(entries)

    all_images.sort(key=lambda item: (item["folder"], item["rel_path"]))

    index_payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "references_dir": str(refs_dir),
        "total_images": len(all_images),
        "counts": counts,
        "errors": all_errors,
        "images": all_images,
    }

    out_path = refs_dir / "index.json"
    out_path.write_text(json.dumps(index_payload, indent=2) + "\n", encoding="utf-8")

    print(f"References dir: {refs_dir}")
    for folder_name in SCAN_FOLDERS:
        print(f"  {folder_name}: {counts[folder_name]} image(s)")
    print(f"Total indexed: {len(all_images)} | Errors: {len(all_errors)}")
    print(f"Wrote {out_path}")


if __name__ == "__main__":
    main()
