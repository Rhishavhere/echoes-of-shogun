const { app, BrowserWindow, session } = require("electron");
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, reply, details) =>
      reply(
        contents === win.webContents &&
          permission === "media" &&
          details.mediaTypes?.length === 1 &&
          details.mediaTypes[0] === "video",
      ),
  );
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    autoHideMenuBar: true,
    backgroundColor: "#091422",
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile("dist/index.html");
});
app.on("window-all-closed", () => app.quit());
