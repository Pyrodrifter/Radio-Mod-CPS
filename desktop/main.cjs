const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell } = require("electron");
const { existsSync } = require("node:fs");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pageStore, versionOf } = require("./update.cjs");

const pageUrl = "cps://desktop/";
const externalLinks = new Set([
  "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE",
  "https://www.ariss.org/current-status-of-iss-stations.html",
  "https://baofengtech.com/product/bf-f8hp-pro/",
  "https://www.baofengradio.com/blogs/news/how-to-update-uv-25-plus-firmware",
]);
const repoPage = "https://github.com/";       // the projects and releases the page links to
// What the page exports for the user gets a save dialog; everything else is a backup.
const userFiles = [
  { name: /\.csv$/i, title: "Save channels", filter: { name: "CHIRP CSV", extensions: ["csv"] } },
  { name: /^theme-.*\.json$/i, title: "Export theme", filter: { name: "Theme", extensions: ["json"] } },
  { name: /^startup-animation-(?!backup-).*\.json$/i, title: "Save startup animation", filter: { name: "Startup animation", extensions: ["json"] } },
  { name: /\.bf$/i, title: "Save firmware", filter: { name: "Radio firmware", extensions: ["BF"] } },
  { name: /\.ufw$/i, title: "Save firmware", filter: { name: "Radio firmware", extensions: ["ufw"] } },
  { name: /\.dat$/i, title: "Save firmware", filter: { name: "Radio firmware", extensions: ["dat"] } },
  { name: /^(?!.*-\d{8}-\d{6}\.bin$).*\.bin$/i, title: "Save firmware", filter: { name: "Radio firmware", extensions: ["bin"] } },   // backups end in the time
  { name: /^beowulf.*\.html$/i, title: "Save firmware", filter: { name: "Web page", extensions: ["html"] } },   // it is a page that installs itself
  { name: /\.html$/i, title: "Save the CPS page", filter: { name: "Web page", extensions: ["html"] } },
];
const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src blob:",
  "connect-src https://api.github.com https://raw.githubusercontent.com",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

protocol.registerSchemesAsPrivileged([{
  scheme: "cps",
  privileges: { standard: true, secure: true },
}]);

function appOrigin(url) {
  return url === pageUrl || url === pageUrl.slice(0, -1);
}

// Before version 0.3.0 the app was called AR-5RM CPS. Where that has been used, its settings and backups stay in use.
const oldName = "AR-5RM CPS";
const oldSettings = path.join(app.getPath("appData"), oldName);
if (existsSync(oldSettings) && !app.commandLine.hasSwitch("user-data-dir")) app.setPath("userData", oldSettings);

function backupsFolder() {
  const old = path.join(app.getPath("documents"), oldName, "Backups");
  return existsSync(old) ? old : path.join(app.getPath("documents"), "BaoForge", "Backups");
}

let store, assets, running;
async function loadPage() {
  const resourceDir = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, "..");
  const html = await store.choose(await fs.readFile(path.join(resourceDir, "BaoForge.html"), "utf8"));
  running = versionOf(html);
  const desktop = await fs.readFile(path.join(__dirname, "desktop.js"), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/;
  const match = script.exec(html);
  if (!match) throw new Error("The bundled CPS page is missing its script.");
  const page = html.replace(script, '<script src="cps.js"></script><script src="desktop.js"></script>');
  assets = new Map([
    [pageUrl, [page, "text/html"]],
    [pageUrl + "cps.js", [match[1], "text/javascript"]],
    [pageUrl + "desktop.js", [desktop, "text/javascript"]],
  ]);
}

async function serveCps() {
  store = pageStore({ folder: path.join(app.getPath("userData"), "page"), fetch: (url, options) => net.fetch(url, options), appVersion: app.getVersion() });
  await loadPage();
  protocol.handle("cps", request => {
    const asset = assets.get(request.url);
    if (request.method !== "GET" || !asset) return new Response(null, { status: 404 });
    return new Response(asset[0], {
      headers: {
        "Content-Type": asset[1] + "; charset=utf-8",
        "Content-Security-Policy": csp,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  });
}

async function writeBackup(name, bytes) {
  const directory = backupsFolder();
  await fs.mkdir(directory, { recursive: true });
  const { name: stem, ext } = path.parse(name);
  for (let suffix = 0; ; suffix++) {
    const destination = path.join(directory, suffix ? `${stem}-${suffix}${ext}` : name);
    let file;
    try {
      file = await fs.open(destination, "wx");
    } catch (error) {
      if (error.code === "EEXIST") continue;
      throw error;
    }
    try {
      await file.writeFile(bytes);
      await file.sync();
    } catch (error) {
      await file.close();
      await fs.rm(destination, { force: true });
      throw error;
    }
    await file.close();
    return true;
  }
}

async function openBackups() {
  try {
    await fs.mkdir(backupsFolder(), { recursive: true });
    const error = await shell.openPath(backupsFolder());
    if (error) throw new Error(error);
  } catch (error) {
    dialog.showErrorBox("Could not open backups", error.message);
  }
}

function installBridge(win) {
  const contents = win.webContents;
  const session = contents.session;
  let pending;
  const allowed = event => event.sender === contents && event.senderFrame === contents.mainFrame
    && event.senderFrame?.url === pageUrl;
  const serialAllowed = (sender, permission, origin, details) =>
    sender === contents && permission === "serial" && details.isMainFrame && appOrigin(origin);

  session.setPermissionCheckHandler(serialAllowed);
  session.setPermissionRequestHandler((sender, permission, callback, details) => {
    callback(serialAllowed(sender, permission, details.requestingUrl, details));
  });

  function sendPorts() {
    if (pending) contents.send("cps:ports", Array.from(pending.ports.values(), port => ({
      id: port.portId,
      name: port.portName,
      label: port.displayName,
    })));
  }

  function finish(portId) {
    if (!pending) return;
    const { callback } = pending;
    pending = undefined;
    callback(portId);
  }

  session.on("select-serial-port", (event, ports, sender, callback) => {
    event.preventDefault();
    if (sender !== contents || sender.getURL() !== pageUrl) {
      callback("");
      return;
    }
    finish("");
    pending = { callback, ports: new Map(ports.map(port => [port.portId, port])) };
    sendPorts();
  });
  session.on("serial-port-added", (_event, port, sender) => {
    if (sender !== contents || !pending) return;
    pending.ports.set(port.portId, port);
    sendPorts();
  });
  session.on("serial-port-removed", (_event, port, sender) => {
    if (sender !== contents || !pending) return;
    pending.ports.delete(port.portId);
    sendPorts();
  });
  ipcMain.on("cps:choose-port", (event, id) => {
    if (!allowed(event) || !pending) return;
    if (id === "" || pending.ports.has(id)) finish(id);
    else sendPorts();
  });
  contents.on("render-process-gone", () => finish(""));
  win.on("closed", () => finish(""));

  ipcMain.handle("cps:open-backups", event => {
    if (!allowed(event)) throw new Error("The CPS window is required to open backups.");
    return openBackups();
  });
  ipcMain.handle("cps:install-update", async event => {
    if (!allowed(event)) throw new Error("The CPS window is required to update.");
    try { return { version: await store.install(running) }; } catch (error) { return { error: error.message }; }
  });
  ipcMain.handle("cps:use-page", async event => {
    if (!allowed(event)) throw new Error("The CPS window is required to update.");
    await loadPage();
    contents.reloadIgnoringCache();
  });
  ipcMain.on("cps:started", event => {
    if (allowed(event)) store.started().catch(() => {});
  });
  ipcMain.handle("cps:save-file", async (event, name, data) => {
    if (!allowed(event)) throw new Error("The CPS window is required to save files.");
    if (typeof name !== "string" || !/^[a-z0-9][\w-]*(\.[\w-]+)*\.(csv|bin|json|txt|app|html|bf|ufw|dat)$/i.test(name)) {
      throw new Error("Invalid CPS file name.");
    }
    if (typeof data !== "string" && !ArrayBuffer.isView(data)) {
      throw new Error("Invalid CPS file data.");
    }
    const bytes = Buffer.from(data);
    const kind = userFiles.find(item => item.name.test(name));
    if (!kind) return writeBackup(name, bytes);
    const result = await dialog.showSaveDialog(win, {
      title: kind.title,
      defaultPath: path.join(app.getPath("documents"), name),
      filters: [kind.filter],
    });
    if (result.canceled) return false;
    await fs.writeFile(result.filePath, bytes, { flush: true });
    return true;
  });
}

function installMenu(win) {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: "File",
      submenu: [{
        label: "Open backup folder",
        click: openBackups,
      }, { type: "separator" }, { role: "quit" }],
    },
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }] },
  ]));
  win.webContents.on("will-prevent-unload", event => {
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      buttons: ["Stay", "Close CPS"],
      defaultId: 0,
      cancelId: 0,
      message: "The CPS has unsaved changes or an active operation.",
      detail: "Finish any radio transfer before closing the app.",
    });
    if (choice === 1) event.preventDefault();
  });
}

async function start() {
  await serveCps();
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 760,
    minHeight: 560,
    backgroundColor: "#2a323b",
    title: "BaoForge",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#2a323b", symbolColor: "#c4ced6", height: 72 },
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  installBridge(win);
  installMenu(win);
  win.webContents.on("will-navigate", event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (externalLinks.has(url) || (url.startsWith(repoPage) && !url.includes(".."))) shell.openExternal(url).catch(error => {
      dialog.showErrorBox("Could not open link", error.message);
    });
    return { action: "deny" };
  });
  app.on("second-instance", () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  await win.loadURL(pageUrl);
}

if (app.requestSingleInstanceLock()) {
  app.whenReady().then(start).catch(error => {
    dialog.showErrorBox("Could not start BaoForge", error.message);
    app.exit(1);
  });
  app.on("window-all-closed", () => app.quit());
} else {
  app.quit();
}
