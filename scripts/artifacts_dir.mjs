import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HDD_VOLUME = "/Volumes/KraneArchive1";
const HDD_ARTIFACTS_DIR = path.join(HDD_VOLUME, "roly-x-poly-artifacts");

/**
 * Resolve artifacts directory so heavy footage/captures stay on the HDD when mounted:
 *  1. ROLY_ARTIFACTS_DIR environment variable
 *  2. /Volumes/KraneArchive1/roly-x-poly-artifacts (macOS, when writable)
 *  3. Local <repo>/artifacts fallback
 */
export function resolveArtifactsRoot(override) {
  if (override && String(override).trim()) {
    return path.resolve(String(override).trim());
  }
  const envDir = process.env.ROLY_ARTIFACTS_DIR?.trim();
  if (envDir) {
    return path.resolve(envDir);
  }
  if (process.platform === "darwin") {
    try {
      if (fs.existsSync(HDD_VOLUME)) {
        fs.accessSync(HDD_VOLUME, fs.constants.W_OK);
        return HDD_ARTIFACTS_DIR;
      }
    } catch {
      // Fall through to local artifacts directory
    }
  }
  return path.join(REPO_ROOT, "artifacts");
}

export function getRepoRoot() {
  return REPO_ROOT;
}
