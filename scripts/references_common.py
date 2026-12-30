#!/usr/bin/env python3
"""
Worktree-safe resolution helpers for the local references/ map lab.
Pure Python standard library (zero numpy or third-party dependencies).
"""
from __future__ import annotations

import os
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def resolve_references_dir(override: str | Path | None = None) -> Path:
    """Resolve references directory in worktree-safe order:
    1. Explicit override argument
    2. ROLY_REFERENCES_DIR environment variable
    3. Main git worktree root via `git rev-parse --git-common-dir` parent / "references"
    4. Local REPO_ROOT / "references"
    """
    if override is not None and str(override).strip():
        return Path(override).expanduser().resolve()

    env_val = os.environ.get("ROLY_REFERENCES_DIR", "").strip()
    if env_val:
        return Path(env_val).expanduser().resolve()

    try:
        proc = subprocess.run(
            ["git", "rev-parse", "--git-common-dir"],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            raw_common = proc.stdout.strip()
            if raw_common:
                common_dir = Path(raw_common)
                if not common_dir.is_absolute():
                    common_dir = (REPO_ROOT / common_dir).resolve()
                else:
                    common_dir = common_dir.resolve()
                return common_dir.parent / "references"
    except OSError:
        pass

    return REPO_ROOT / "references"
