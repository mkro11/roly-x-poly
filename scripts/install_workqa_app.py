#!/usr/bin/env python3
"""
Builds and installs the macOS WorkQA.app Desktop launcher with a custom
pure-Pillow pixel-art Roly AppIcon.icns.

Zero numpy dependency. Uses macOS built-in /usr/bin/iconutil.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ASSETS_DIR = ROOT / "public" / "assets"
DEFAULT_DEST = Path.home() / "Desktop" / "WorkQA.app"
LSREGISTER = Path(
    "/System/Library/Frameworks/CoreServices.framework/Frameworks/"
    "LaunchServices.framework/Support/lsregister"
)


def load_bold_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/System/Library/Fonts/SFNSMono.ttf",
        "/System/Library/Fonts/Menlo.ttc",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/System/Library/Fonts/HelveticaNeue.ttc",
    ]
    for path in candidates:
        if os.path.isfile(path):
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def build_icon_png(out_png: Path) -> Image.Image:
    """Render a 1024x1024 macOS rounded-square WorkQA icon using idle_0 from roly_sheet."""
    size = 1024
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))

    # macOS icon grid inset (~824x824 centered inside 1024x1024)
    inset = 100
    box = (inset, inset, size - inset, size - inset)
    radius = 185

    # Soft outer drop shadow
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    s_draw = ImageDraw.Draw(shadow)
    s_draw.rounded_rectangle(
        (box[0], box[1] + 22, box[2], box[3] + 22),
        radius=radius,
        fill=(0, 0, 0, 125),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=28))
    canvas.alpha_composite(shadow)

    # Squircle body mask
    mask = Image.new("L", (size, size), 0)
    m_draw = ImageDraw.Draw(mask)
    m_draw.rounded_rectangle(box, radius=radius, fill=255)

    # Vertical midnight-blue gradient (#0b152c -> #162b54)
    body = Image.new("RGBA", (size, size), (11, 21, 44, 255))
    b_draw = ImageDraw.Draw(body)
    top_rgb = (11, 21, 44)
    bot_rgb = (22, 43, 84)
    span = max(1, box[3] - box[1])
    for y in range(box[1], box[3] + 1):
        t = (y - box[1]) / span
        r = int(round(top_rgb[0] + (bot_rgb[0] - top_rgb[0]) * t))
        g = int(round(top_rgb[1] + (bot_rgb[1] - top_rgb[1]) * t))
        b = int(round(top_rgb[2] + (bot_rgb[2] - top_rgb[2]) * t))
        b_draw.line([(box[0], y), (box[2], y)], fill=(r, g, b, 255))

    # Subtle QA blueprint grid
    grid_col = (52, 92, 160, 48)
    for gx in range(box[0] + 58, box[2], 78):
        b_draw.line([(gx, box[1]), (gx, box[3])], fill=grid_col, width=2)
    for gy in range(box[1] + 58, box[3], 78):
        b_draw.line([(box[0], gy), (box[2], gy)], fill=grid_col, width=2)

    # Soft cyan glow ring behind Roly
    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    g_draw = ImageDraw.Draw(glow)
    cx, cy = size // 2, 428
    g_draw.ellipse((cx - 270, cy - 270, cx + 270, cy + 270), fill=(38, 200, 240, 48))
    g_draw.ellipse((cx - 210, cy - 210, cx + 210, cy + 210), outline=(108, 242, 255, 110), width=8)
    glow = glow.filter(ImageFilter.GaussianBlur(radius=14))
    body.alpha_composite(glow)

    # Crisp diagonal speed-tier arc accent behind Roly
    b_draw.arc((cx - 236, cy - 236, cx + 236, cy + 236), start=198, end=342, fill=(255, 214, 102, 215), width=12)
    b_draw.arc((cx - 236, cy - 236, cx + 236, cy + 236), start=22, end=158, fill=(108, 242, 255, 145), width=8)

    # Extract idle_0 sprite (fallback to first frame) with nearest-neighbor pixel upscale
    meta = json.loads((ASSETS_DIR / "roly_sheet.json").read_text(encoding="utf-8"))
    frames = meta.get("frames", {})
    frame_key = "idle_0" if "idle_0" in frames else next(iter(frames))
    fr = frames[frame_key]["frame"]
    with Image.open(ASSETS_DIR / "roly_sheet.png") as sheet_im:
        sprite = sheet_im.convert("RGBA").crop(
            (fr["x"], fr["y"], fr["x"] + fr["w"], fr["y"] + fr["h"])
        )
    bbox = sprite.getbbox()
    if bbox:
        sprite = sprite.crop(bbox)
    target_w = 500
    target_h = int(round(sprite.height * (target_w / max(1, sprite.width))))
    if target_h > 420:
        target_h = 420
        target_w = int(round(sprite.width * (target_h / max(1, sprite.height))))
    sprite_big = sprite.resize((target_w, target_h), Image.Resampling.NEAREST)

    # Ground shadow under sprite
    sp_shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ss_draw = ImageDraw.Draw(sp_shadow)
    ss_draw.ellipse((cx - 190, 588, cx + 190, 646), fill=(4, 8, 20, 175))
    sp_shadow = sp_shadow.filter(ImageFilter.GaussianBlur(radius=12))
    body.alpha_composite(sp_shadow)

    sp_x = cx - sprite_big.width // 2
    sp_y = 618 - sprite_big.height
    body.alpha_composite(sprite_big, (sp_x, sp_y))

    # Bottom pill badge with bold WorkQA label
    badge_w, badge_h = 620, 148
    bx0 = (size - badge_w) // 2
    by0 = 696
    b_draw.rounded_rectangle(
        (bx0, by0, bx0 + badge_w, by0 + badge_h),
        radius=42,
        fill=(10, 17, 34, 242),
        outline=(108, 242, 255, 255),
        width=9,
    )
    font = load_bold_font(104)
    label = "WorkQA"
    tb = b_draw.textbbox((0, 0), label, font=font)
    tw, th = tb[2] - tb[0], tb[3] - tb[1]
    tx = (size - tw) // 2 - tb[0]
    ty = by0 + (badge_h - th) // 2 - tb[1]
    b_draw.text((tx, ty), label, font=font, fill=(238, 248, 255, 255))

    # Composite body through squircle mask + glowing cyan outer rim
    canvas.paste(body, (0, 0), mask)
    r_draw = ImageDraw.Draw(canvas)
    r_draw.rounded_rectangle(box, radius=radius, outline=(108, 242, 255, 235), width=10)

    out_png.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_png, format="PNG")
    return canvas


def build_icns(master_png: Image.Image, out_icns: Path) -> None:
    iconutil = shutil.which("iconutil") or "/usr/bin/iconutil"
    if not os.path.isfile(iconutil):
        raise RuntimeError("macOS iconutil not found; cannot compile AppIcon.icns.")

    specs = [
        ("icon_16x16.png", 16),
        ("icon_16x16@2x.png", 32),
        ("icon_32x32.png", 32),
        ("icon_32x32@2x.png", 64),
        ("icon_128x128.png", 128),
        ("icon_128x128@2x.png", 256),
        ("icon_256x256.png", 256),
        ("icon_256x256@2x.png", 512),
        ("icon_512x512.png", 512),
        ("icon_512x512@2x.png", 1024),
    ]
    with tempfile.TemporaryDirectory() as td:
        iconset_dir = Path(td) / "AppIcon.iconset"
        iconset_dir.mkdir(parents=True, exist_ok=True)
        for filename, px in specs:
            resized = master_png.resize((px, px), Image.Resampling.LANCZOS)
            resized.save(iconset_dir / filename, format="PNG")
        out_icns.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [iconutil, "-c", "icns", str(iconset_dir), "-o", str(out_icns)],
            check=True,
        )


def write_info_plist(plist_path: Path) -> None:
    content = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>WorkQA</string>
  <key>CFBundleDisplayName</key>
  <string>WorkQA</string>
  <key>CFBundleIdentifier</key>
  <string>com.rolyxpoly.workqa</string>
  <key>CFBundleVersion</key>
  <string>1.0</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
"""
    plist_path.write_text(content, encoding="utf-8")


def write_launcher(launch_path: Path, repo_dir: Path) -> None:
    escaped_repo = str(repo_dir).replace('"', '\\"')
    content = f"""#!/bin/zsh
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

PORT="${{WORKQA_PORT:-5178}}"
REPO_DIR="{escaped_repo}"
LOG_FILE="/tmp/workqa.log"
PID_FILE="/tmp/workqa.pid"

open_url() {{
  local target_url="$1"
  if [[ "${{WORKQA_NO_OPEN:-0}}" != "1" ]]; then
    open "${{target_url}}"
  fi
}}

alert_err() {{
  local msg="$1"
  if [[ "${{WORKQA_NO_OPEN:-0}}" != "1" ]]; then
    osascript -e "display alert \\"WorkQA\\" message \\"${{msg}}\\" as critical"
  else
    print -u2 "WorkQA error: ${{msg}}"
  fi
}}

# Single-instance reuse: open existing WorkQA server if healthy
if curl -sf --max-time 1 "http://127.0.0.1:${{PORT}}/qa/scenarios/manifest.json" >/dev/null 2>&1; then
  open_url "http://127.0.0.1:${{PORT}}/?qa=1"
  exit 0
fi

# Verify external SSD repo is mounted
if [[ ! -d "${{REPO_DIR}}" ]]; then
  alert_err "Project drive not mounted at ${{REPO_DIR}}."
  exit 1
fi

# Resolve Node dynamically so Homebrew upgrades never break the launcher
NODE_BIN=""
for candidate in /opt/homebrew/bin/node /usr/local/bin/node "$(command -v node 2>/dev/null)"; do
  if [[ -n "${{candidate}}" && -x "${{candidate}}" ]]; then
    NODE_BIN="${{candidate}}"
    break
  fi
done
if [[ -z "${{NODE_BIN}}" ]]; then
  alert_err "Node.js not found. Install Node 22+ to launch WorkQA."
  exit 1
fi

cd "${{REPO_DIR}}" || exit 1
: > "${{LOG_FILE}}"
nohup "${{NODE_BIN}}" "node_modules/vite/bin/vite.js" --host 127.0.0.1 --port "${{PORT}}" > "${{LOG_FILE}}" 2>&1 &
SERVER_PID=$!
echo "${{SERVER_PID}}" > "${{PID_FILE}}"

# Poll up to 8s for Vite to bind and serve WorkQA manifest
ACTUAL_PORT="${{PORT}}"
for i in {{1..40}}; do
  if [[ -f "${{LOG_FILE}}" ]]; then
    PARSED_PORT="$(sed -E 's/\\x1b\\[[0-9;]*[A-Za-z]//g' "${{LOG_FILE}}" | grep -Eo 'http://127\\.0\\.0\\.1:[0-9]+' | head -n 1 | sed -E 's/.*://')"
    if [[ -n "${{PARSED_PORT}}" ]]; then
      ACTUAL_PORT="${{PARSED_PORT}}"
    fi
  fi
  if curl -sf --max-time 1 "http://127.0.0.1:${{ACTUAL_PORT}}/qa/scenarios/manifest.json" >/dev/null 2>&1; then
    open_url "http://127.0.0.1:${{ACTUAL_PORT}}/?qa=1"
    exit 0
  fi
  if ! kill -0 "${{SERVER_PID}}" >/dev/null 2>&1; then
    alert_err "WorkQA server exited early. Check /tmp/workqa.log for details."
    exit 1
  fi
  sleep 0.2
done

alert_err "WorkQA server did not start in time. Check /tmp/workqa.log for details."
exit 1
"""
    launch_path.write_text(content, encoding="utf-8")
    launch_path.chmod(launch_path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)


def main() -> None:
    if sys.platform != "darwin":
        raise SystemExit("install_workqa_app.py currently builds macOS .app bundles only.")

    parser = argparse.ArgumentParser(description="Build and install WorkQA.app on macOS.")
    parser.add_argument("--dest", default=str(DEFAULT_DEST), help="Destination .app path (default: ~/Desktop/WorkQA.app)")
    parser.add_argument("--preview-png", default=None, help="Optional 512x512 PNG preview output path.")
    args = parser.parse_args()

    dest = Path(args.dest).expanduser().resolve()
    if dest.suffix != ".app":
        raise ValueError(f"Destination must end with .app: {dest}")

    contents = dest / "Contents"
    macos_dir = contents / "MacOS"
    resources_dir = contents / "Resources"

    with tempfile.TemporaryDirectory() as td:
        tmp_master = Path(td) / "workqa_1024.png"
        master_img = build_icon_png(tmp_master)
        if args.preview_png:
            preview_path = Path(args.preview_png).expanduser().resolve()
            preview_path.parent.mkdir(parents=True, exist_ok=True)
            master_img.resize((512, 512), Image.Resampling.LANCZOS).save(preview_path, format="PNG")
        tmp_icns = Path(td) / "AppIcon.icns"
        build_icns(master_img, tmp_icns)

        # Build bundle cleanly in temp sibling and swap into place
        stage_app = dest.parent / f".staging_{dest.name}"
        if stage_app.exists():
            shutil.rmtree(stage_app)
        (stage_app / "Contents" / "MacOS").mkdir(parents=True, exist_ok=True)
        (stage_app / "Contents" / "Resources").mkdir(parents=True, exist_ok=True)

        write_info_plist(stage_app / "Contents" / "Info.plist")
        write_launcher(stage_app / "Contents" / "MacOS" / "launch", ROOT)
        shutil.copy2(tmp_icns, stage_app / "Contents" / "Resources" / "AppIcon.icns")

        if dest.exists():
            shutil.rmtree(dest)
        stage_app.rename(dest)

    # Best-effort LaunchServices refresh so Finder shows the new icon immediately
    os.utime(dest, None)
    if LSREGISTER.is_file():
        subprocess.run([str(LSREGISTER), "-f", str(dest)], check=False)

    print(f"Installed WorkQA app: {dest}")


if __name__ == "__main__":
    main()
