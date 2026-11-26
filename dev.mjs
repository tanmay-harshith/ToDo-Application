import { spawn } from "node:child_process";
const children = [
  spawn(process.execPath, ["server/index.mjs"], { stdio: "inherit" }),
  spawn(
    process.execPath,
    ["node_modules/vite/bin/vite.js", ...process.argv.slice(2)],
    { stdio: "inherit" },
  ),
];
let closing = false;
function close(code) {
  if (closing) return;
  closing = true;
  children.forEach((child) => child.kill());
  process.exitCode = code;
}
children.forEach((child) => child.on("exit", (code) => close(code ?? 0)));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => close(0));
