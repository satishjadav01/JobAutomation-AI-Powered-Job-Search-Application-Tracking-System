import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const backendDir = path.join(rootDir, "backend");

const backend = spawn(
  process.execPath,
  [path.join(backendDir, "node_modules", "tsx", "dist", "cli.mjs"), "watch", "src/server.ts"],
  {
    cwd: backendDir,
    stdio: "inherit",
  }
);

const frontend = spawn(
  process.execPath,
  [path.join(rootDir, "node_modules", "next", "dist", "bin", "next"), "dev"],
  {
    cwd: rootDir,
    stdio: "inherit",
  }
);

function shutdown() {
  if (!backend.killed) backend.kill();
  if (!frontend.killed) frontend.kill();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

backend.on("exit", (code) => {
  if (code && code !== 0) {
    if (!frontend.killed) frontend.kill();
    process.exit(code);
  }
});

frontend.on("exit", (code) => {
  if (!backend.killed) backend.kill();
  process.exit(code ?? 0);
});
