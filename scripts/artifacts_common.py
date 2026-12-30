#!/usr/bin/env python3
"""
Shared artifacts directory resolver (pure Python stdlib).
Priority order:
  1. Explicit override argument
  2. ROLY_ARTIFACTS_DIR environment variable
  3. /Volumes/KraneArchive1/roly-x-poly-artifacts (macOS, when mounted & writable)
  4. Local <repo>/artifacts fallback
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
HDD_VOLUME = Path("/Volumes/KraneArchive1")
HDD_ARTIFACTS_DIR = HDD_VOLUME / "roly-x-poly-artifacts"


def resolve_artifacts_root(override: str | Path | None = None) -> Path:
    if override is not None and str(override).strip():
        return Path(override).expanduser().resolve()

    env_val = os.environ.get("ROLY_ARTIFACTS_DIR", "").strip()
    if env_val:
        return Path(env_val).expanduser().resolve()

    if sys.platform == "darwin" and HDD_VOLUME.is_dir() and os.access(HDD_VOLUME, os.W_OK):
        return HDD_ARTIFACTS_DIR

    return REPO_ROOT / "artifacts"
