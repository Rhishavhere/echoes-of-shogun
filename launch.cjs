const electron = require("fs").existsSync(".runtime/electron.exe")
  ? require("path").resolve(".runtime/electron.exe")
  : require("electron");
require("child_process")
  .spawn(electron, ["."], { stdio: "inherit" })
  .on("exit", (code) => (process.exitCode = code ?? 1));
