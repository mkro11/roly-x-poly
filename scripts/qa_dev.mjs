import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VITE_BIN = path.join(ROOT, "node_modules", "vite", "bin", "vite.js");

function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
}

function openBrowser(url) {
  try {
    let browserChild;
    if (process.platform === "darwin") {
      browserChild = spawn("open", [url], { stdio: "ignore", detached: true });
    } else if (process.platform === "win32") {
      browserChild = spawn("cmd.exe", ["/c", "start", "", url], { stdio: "ignore", detached: true });
    } else {
      browserChild = spawn("xdg-open", [url], { stdio: "ignore", detached: true });
    }
    browserChild.on("error", () => {});
    browserChild.unref();
  } catch {
    // Non-fatal: user can open the printed URL manually.
  }
}

const args = process.argv.slice(2);
const noOpen = args.includes("--no-open");
const portIdx = args.indexOf("--port");
const port = portIdx !== -1 && args[portIdx + 1] ? args[portIdx + 1] : null;
const viteArgs = [VITE_BIN, "--host", "127.0.0.1"];
if (port) viteArgs.push("--port", port);

const child = spawn(process.execPath, viteArgs, {
  cwd: ROOT,
  stdio: ["inherit", "pipe", "pipe"],
});

let opened = false;
let buf = "";

const handleChunk = (chunk, stream) => {
  stream.write(chunk);
  if (opened) return;
  buf = (buf + chunk.toString("utf8")).slice(-4096);
  const match = stripAnsi(buf).match(/http:\/\/127\.0\.0\.1:(\d+)/);
  if (match) {
    opened = true;
    const qaUrl = `http://127.0.0.1:${match[1]}/?qa=1`;
    console.log(`\nWorkQA URL: ${qaUrl}\n`);
    if (!noOpen) openBrowser(qaUrl);
  }
};

child.stdout.on("data", (c) => handleChunk(c, process.stdout));
child.stderr.on("data", (c) => handleChunk(c, process.stderr));

const shutdown = (sig) => {
  if (child.exitCode === null && !child.killed) {
    try {
      child.kill(sig);
    } catch {
      // Ignore
    }
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
child.on("exit", (code) => process.exit(code ?? 0));
