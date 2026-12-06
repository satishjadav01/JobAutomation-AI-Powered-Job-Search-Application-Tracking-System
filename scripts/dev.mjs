import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const npmCmd = isWin ? "npm.cmd" : "npm";

const backend = spawn(npmCmd, ["--prefix", "backend", "run", "dev"], {
  stdio: "inherit",
});

const frontend = spawn(npmCmd, ["run", "dev:next"], {
  stdio: "inherit",
});

function shutdown(signal) {
  backend.kill(signal);
  frontend.kill(signal);
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

backend.on("exit", (code) => {
  if (code && code !== 0) {
    frontend.kill();
    process.exit(code);
  }
});

frontend.on("exit", (code) => {
  backend.kill();
  process.exit(code ?? 0);
});
