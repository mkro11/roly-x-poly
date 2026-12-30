import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { StageBlueprint, TerrainChain } from "../src/world/blueprint";

const SOCKET_COLORS: Record<string, string> = {
  spawn: "#38e89c",
  teleporter: "#b77cff",
  chest: "#ffd166",
  poi: "#4cc9f0",
};

function escXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function fmt(n: number): string {
  return Number(n.toFixed(1)).toString();
}

function renderTerrainChain(
  chain: TerrainChain,
  offsetX: number,
  offsetY: number,
  isGhost: boolean
): string {
  const pts = chain.points.map((p) => `${fmt(p.x + offsetX)},${fmt(p.y + offsetY)}`).join(" ");
  const isSolid = chain.kind === "SOLID";
  const stroke = isSolid ? "#6cb4ff" : "#90f1ef";
  const strokeWidth = isGhost ? 4 : isSolid ? 7 : 5;
  const dash = isSolid ? "" : ' stroke-dasharray="18 10"';
  const opacity = isGhost ? ' opacity="0.35"' : "";
  const tag = chain.closed ? "polygon" : "polyline";

  const lines: string[] = [];
  lines.push(
    `<${tag} points="${pts}" fill="none" stroke="${stroke}" stroke-width="${strokeWidth}"${dash}${opacity} stroke-linecap="round" stroke-linejoin="round" />`
  );

  // Segment normal ticks (primary copy only)
  if (!isGhost) {
    const segCount = chain.closed ? chain.points.length : chain.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = chain.points[i];
      const b = chain.points[(i + 1) % chain.points.length];
      const mx = (a.x + b.x) * 0.5 + offsetX;
      const my = (a.y + b.y) * 0.5 + offsetY;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      // Upward-ish left normal in screen coordinates (y-down)
      const nx = dy / len;
      const ny = -dx / len;
      const tickLen = isSolid ? 22 : 14;
      lines.push(
        `<line x1="${fmt(mx)}" y1="${fmt(my)}" x2="${fmt(mx + nx * tickLen)}" y2="${fmt(
          my + ny * tickLen
        )}" stroke="${stroke}" stroke-width="2" opacity="0.7" />`
      );
    }

    if (chain.decalSurface) {
      const p0 = chain.points[0];
      lines.push(
        `<text x="${fmt(p0.x + offsetX + 12)}" y="${fmt(
          p0.y + offsetY - 12
        )}" fill="#9ec5ff" font-size="22" font-family="monospace">${escXml(
          `${chain.id} [${chain.kind} · decal:${chain.decalSurface}]`
        )}</text>`
      );
    }
  }

  return lines.join("\n");
}

function renderSvg(bp: StageBlueprint): string {
  const { minX, minY, maxX, maxY } = bp.bounds;
  const worldW = maxX - minX;
  const worldH = maxY - minY;
  const ghostMarginX = bp.wrapMode === "HORIZONTAL" ? Math.min(480, worldW * 0.14) : 0;
  const ghostMarginY = bp.wrapMode === "VERTICAL" ? Math.min(360, worldH * 0.18) : 0;
  const padLeft = 80 + ghostMarginX;
  const padRight = 80 + ghostMarginX;
  const padTop = 140 + ghostMarginY;
  const padBottom = 180 + ghostMarginY;

  const vbX = minX - padLeft;
  const vbY = minY - padTop;
  const vbW = worldW + padLeft + padRight;
  const vbH = worldH + padTop + padBottom;

  const vpW = bp.viewportRef?.w ?? 960;
  const vpH = bp.viewportRef?.h ?? 540;
  const vpX = minX + Math.min(180, worldW * 0.08);
  const vpY = minY + Math.max(80, worldH * 0.16);

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${fmt(vbX)} ${fmt(vbY)} ${fmt(vbW)} ${fmt(
      vbH
    )}" width="1600" height="${Math.round((1600 * vbH) / vbW)}">`
  );

  // Defs for arrow marker
  parts.push(`  <defs>
    <marker id="bounce-arrow" markerWidth="10" markerHeight="10" refX="5" refY="5" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="#ff758f" />
    </marker>
    <clipPath id="ghost-left"><rect x="${fmt(minX - ghostMarginX)}" y="${fmt(minY)}" width="${fmt(
    ghostMarginX
  )}" height="${fmt(worldH)}" /></clipPath>
    <clipPath id="ghost-right"><rect x="${fmt(maxX)}" y="${fmt(minY)}" width="${fmt(
    ghostMarginX
  )}" height="${fmt(worldH)}" /></clipPath>
    <clipPath id="ghost-top"><rect x="${fmt(minX)}" y="${fmt(minY - ghostMarginY)}" width="${fmt(
    worldW
  )}" height="${fmt(ghostMarginY)}" /></clipPath>
    <clipPath id="ghost-bottom"><rect x="${fmt(minX)}" y="${fmt(maxY)}" width="${fmt(
    worldW
  )}" height="${fmt(ghostMarginY)}" /></clipPath>
  </defs>`);

  // Background
  parts.push(
    `  <rect x="${fmt(vbX)}" y="${fmt(vbY)}" width="${fmt(vbW)}" height="${fmt(
      vbH
    )}" fill="#0c111d" />`
  );

  // Title header
  parts.push(
    `  <text x="${fmt(minX)}" y="${fmt(
      vbY + 56
    )}" fill="#e6edf8" font-size="40" font-weight="700" font-family="sans-serif">${escXml(
      `${bp.id} — ${bp.label}`
    )}</text>`
  );
  parts.push(
    `  <text x="${fmt(minX)}" y="${fmt(
      vbY + 96
    )}" fill="#8fa3c7" font-size="24" font-family="monospace">${escXml(
      `wrapMode=${bp.wrapMode} | bounds=${worldW}x${worldH} | viewport=${vpW}x${vpH} | schema=v${bp.schemaVersion}`
    )}</text>`
  );

  // Coordinate grid (500-unit major ticks)
  const gridStep = 480;
  for (let gx = minX; gx <= maxX; gx += gridStep) {
    parts.push(
      `  <line x1="${fmt(gx)}" y1="${fmt(minY)}" x2="${fmt(gx)}" y2="${fmt(
        maxY
      )}" stroke="#1b263e" stroke-width="2" />`
    );
    parts.push(
      `  <text x="${fmt(gx + 6)}" y="${fmt(
        minY - 12
      )}" fill="#5c7199" font-size="20" font-family="monospace">${gx}</text>`
    );
  }
  for (let gy = minY; gy <= maxY; gy += gridStep) {
    parts.push(
      `  <line x1="${fmt(minX)}" y1="${fmt(gy)}" x2="${fmt(maxX)}" y2="${fmt(
        gy
      )}" stroke="#1b263e" stroke-width="2" />`
    );
    parts.push(
      `  <text x="${fmt(minX - 68)}" y="${fmt(
        gy + 6
      )}" fill="#5c7199" font-size="20" font-family="monospace">${gy}</text>`
    );
  }

  // Wrap-seam ghost margins
  if (bp.wrapMode === "HORIZONTAL" && ghostMarginX > 0) {
    parts.push(
      `  <rect x="${fmt(minX - ghostMarginX)}" y="${fmt(minY)}" width="${fmt(
        ghostMarginX
      )}" height="${fmt(worldH)}" fill="#162238" opacity="0.55" />`
    );
    parts.push(
      `  <rect x="${fmt(maxX)}" y="${fmt(minY)}" width="${fmt(ghostMarginX)}" height="${fmt(
        worldH
      )}" fill="#162238" opacity="0.55" />`
    );
    parts.push(`  <g clip-path="url(#ghost-left)">`);
    for (const ch of bp.terrain) {
      parts.push("    " + renderTerrainChain(ch, -worldW, 0, true));
    }
    parts.push(`  </g>`);
    parts.push(`  <g clip-path="url(#ghost-right)">`);
    for (const ch of bp.terrain) {
      parts.push("    " + renderTerrainChain(ch, worldW, 0, true));
    }
    parts.push(`  </g>`);
    parts.push(
      `  <text x="${fmt(minX - ghostMarginX + 16)}" y="${fmt(
        minY + 34
      )}" fill="#7f95be" font-size="22" font-family="monospace">WRAP GHOST (-W)</text>`
    );
    parts.push(
      `  <text x="${fmt(maxX + 16)}" y="${fmt(
        minY + 34
      )}" fill="#7f95be" font-size="22" font-family="monospace">WRAP GHOST (+W)</text>`
    );
  } else if (bp.wrapMode === "VERTICAL" && ghostMarginY > 0) {
    parts.push(
      `  <rect x="${fmt(minX)}" y="${fmt(minY - ghostMarginY)}" width="${fmt(
        worldW
      )}" height="${fmt(ghostMarginY)}" fill="#162238" opacity="0.55" />`
    );
    parts.push(
      `  <rect x="${fmt(minX)}" y="${fmt(maxY)}" width="${fmt(worldW)}" height="${fmt(
        ghostMarginY
      )}" fill="#162238" opacity="0.55" />`
    );
    parts.push(`  <g clip-path="url(#ghost-top)">`);
    for (const ch of bp.terrain) {
      parts.push("    " + renderTerrainChain(ch, 0, -worldH, true));
    }
    parts.push(`  </g>`);
    parts.push(`  <g clip-path="url(#ghost-bottom)">`);
    for (const ch of bp.terrain) {
      parts.push("    " + renderTerrainChain(ch, 0, worldH, true));
    }
    parts.push(`  </g>`);
  }

  // World bounds rectangle
  const seamStroke = bp.wrapMode === "NONE" ? "#6c7a96" : "#40e8ff";
  parts.push(
    `  <rect x="${fmt(minX)}" y="${fmt(minY)}" width="${fmt(worldW)}" height="${fmt(
      worldH
    )}" fill="none" stroke="${seamStroke}" stroke-width="5" stroke-dasharray="16 10" />`
  );

  // Pit zones
  for (const p of bp.pitZones) {
    parts.push(
      `  <rect x="${fmt(p.x)}" y="${fmt(p.y)}" width="${fmt(p.w)}" height="${fmt(
        p.h
      )}" fill="#ff4d6d" fill-opacity="0.22" stroke="#ff758f" stroke-width="3" stroke-dasharray="10 6" />`
    );
    parts.push(
      `  <text x="${fmt(p.x + 12)}" y="${fmt(
        p.y + 30
      )}" fill="#ff9eb0" font-size="22" font-family="monospace">${escXml(
        `PIT: ${p.id} (${p.mode})`
      )}</text>`
    );
    if (p.bounceTarget) {
      const cx = p.x + p.w * 0.5;
      const cy = p.y + p.h * 0.25;
      parts.push(
        `  <line x1="${fmt(cx)}" y1="${fmt(cy)}" x2="${fmt(p.bounceTarget.x)}" y2="${fmt(
          p.bounceTarget.y
        )}" stroke="#ff758f" stroke-width="4" stroke-dasharray="12 8" marker-end="url(#bounce-arrow)" />`
      );
    }
  }

  // Secret zones
  for (const s of bp.secrets) {
    parts.push(
      `  <rect x="${fmt(s.x)}" y="${fmt(s.y)}" width="${fmt(s.w)}" height="${fmt(
        s.h
      )}" fill="#f9c74f" fill-opacity="0.16" stroke="#f9c74f" stroke-width="3" stroke-dasharray="8 6" />`
    );
    parts.push(
      `  <text x="${fmt(s.x + 10)}" y="${fmt(
        s.y + 28
      )}" fill="#ffe194" font-size="20" font-family="monospace">${escXml(
        `SECRET: ${s.id} [${s.solutionTags.join(", ")}]`
      )}</text>`
    );
  }

  // Fixed barriers
  for (const b of bp.barriers) {
    parts.push(
      `  <rect x="${fmt(b.x)}" y="${fmt(b.y)}" width="${fmt(b.w)}" height="${fmt(
        b.h
      )}" fill="#ff9f1c" fill-opacity="0.35" stroke="#ffbf69" stroke-width="4" />`
    );
    parts.push(
      `  <text x="${fmt(b.x + 8)}" y="${fmt(
        b.y - 10
      )}" fill="#ffd599" font-size="20" font-family="monospace">${escXml(
        `BARRIER: ${b.id}`
      )}</text>`
    );
  }

  // Primary terrain chains
  for (const ch of bp.terrain) {
    parts.push("  " + renderTerrainChain(ch, 0, 0, false));
  }

  // Generic toys
  for (const t of bp.toys) {
    parts.push(
      `  <polygon points="${fmt(t.x)},${fmt(t.y - 24)} ${fmt(t.x + 24)},${fmt(t.y)} ${fmt(
        t.x
      )},${fmt(t.y + 24)} ${fmt(t.x - 24)},${fmt(
        t.y
      )}" fill="#f72585" fill-opacity="0.45" stroke="#ff70b8" stroke-width="3" />`
    );
    parts.push(
      `  <text x="${fmt(t.x + 30)}" y="${fmt(
        t.y + 8
      )}" fill="#ffb3da" font-size="20" font-family="monospace">${escXml(
        `${t.id} (${t.kind})`
      )}</text>`
    );
  }

  // Randomized sockets
  for (const s of bp.sockets) {
    const color = SOCKET_COLORS[s.kind] ?? "#ffffff";
    const r = Math.max(18, s.radius ?? 16);
    parts.push(
      `  <circle cx="${fmt(s.x)}" cy="${fmt(s.y)}" r="${fmt(
        r
      )}" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="4" />`
    );
    parts.push(
      `  <circle cx="${fmt(s.x)}" cy="${fmt(s.y)}" r="6" fill="${color}" />`
    );
    parts.push(
      `  <text x="${fmt(s.x + r + 8)}" y="${fmt(
        s.y + 7
      )}" fill="${color}" font-size="20" font-family="monospace">${escXml(
        `${s.kind}:${s.id}`
      )}</text>`
    );
  }

  // 960x540 viewport scale box
  parts.push(
    `  <rect x="${fmt(vpX)}" y="${fmt(vpY)}" width="${fmt(vpW)}" height="${fmt(
      vpH
    )}" fill="none" stroke="#ffffff" stroke-width="4" stroke-dasharray="14 8" opacity="0.85" />`
  );
  parts.push(
    `  <text x="${fmt(vpX + 14)}" y="${fmt(
      vpY + 34
    )}" fill="#ffffff" font-size="24" font-family="monospace" opacity="0.9">${escXml(
      `${vpW}x${vpH} CAMERA REF`
    )}</text>`
  );

  // Legend footer
  const legY = maxY + ghostMarginY + 76;
  const legendItems: Array<[string, string]> = [
    ["SOLID terrain", "#6cb4ff"],
    ["ONEWAY deck", "#90f1ef"],
    ["Barrier", "#ffbf69"],
    ["Pit zone", "#ff758f"],
    ["Secret zone", "#f9c74f"],
    ["Toy (generic)", "#ff70b8"],
    ["spawn", SOCKET_COLORS.spawn],
    ["teleporter", SOCKET_COLORS.teleporter],
    ["chest", SOCKET_COLORS.chest],
    ["poi", SOCKET_COLORS.poi],
  ];
  let legX = minX;
  for (const [label, color] of legendItems) {
    parts.push(
      `  <rect x="${fmt(legX)}" y="${fmt(legY)}" width="24" height="24" fill="${color}" rx="4" />`
    );
    parts.push(
      `  <text x="${fmt(legX + 34)}" y="${fmt(
        legY + 20
      )}" fill="#d6e2f5" font-size="22" font-family="sans-serif">${escXml(label)}</text>`
    );
    legX += Math.max(190, label.length * 14 + 70);
  }

  parts.push("</svg>");
  return parts.join("\n") + "\n";
}

function main(): void {
  const args = process.argv.slice(2).filter((arg) => arg !== "--");
  if (args.length === 0) {
    console.error("Usage: npm run render:blueprint -- <blueprint.json> [--out <output.svg>]");
    process.exit(2);
  }

  const inputArg = args[0];
  let outArg: string | null = null;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--out" && args[i + 1]) {
      outArg = args[i + 1];
      i += 1;
    }
  }

  const inputPath = path.resolve(inputArg);
  const bp = JSON.parse(fs.readFileSync(inputPath, "utf8")) as StageBlueprint;

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const outPath = outArg
    ? path.resolve(outArg)
    : path.join(repoRoot, "artifacts", "blueprints", `${bp.id || "stage"}.svg`);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, renderSvg(bp), "utf8");
  console.log(`Rendered SVG blueprint: ${outPath}`);
}

main();
