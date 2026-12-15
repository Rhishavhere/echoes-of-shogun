import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const candidates = [
  resolve(".venv/Scripts/python.exe"),
  resolve(".venv/bin/python"),
];
const python = candidates.find(existsSync) ?? "python";
const [script, ...args] = process.argv.slice(2);
if (!script) {
  console.error("Usage: node vision/run.mjs <script.py> [...args]");
  process.exit(1);
}

spawn(python, [resolve("vision", script), ...args], { stdio: "inherit" }).on(
  "exit",
  (code) => process.exit(code ?? 1),
);
