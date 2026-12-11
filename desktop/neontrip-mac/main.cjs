const {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  powerMonitor,
  session,
  shell,
  Tray,
} = require("electron");
const path = require("node:path");

const OPS_ORIGIN = "https://ops.neontrip.de";
const OPS_ENTRYPOINT = `${OPS_ORIGIN}/ops/voice-copilot?desktop=1`;
const CLOUDFLARE_ACCESS_SUFFIX = ".cloudflareaccess.com";
const PERSISTENT_PARTITION = "persist:neontrip-ops";

let mainWindow = null;
let tray = null;
let isQuitting = false;

const isDevelopment = process.argv.includes("--dev");

function isCloudflareAccessUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.endsWith(CLOUDFLARE_ACCESS_SUFFIX)
    );
  } catch {
    return false;
  }
}

function isAllowedAppUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "https:" && parsed.origin === OPS_ORIGIN) ||
      isCloudflareAccessUrl(url)
    );
  } catch {
    return false;
  }
}

function isOpsUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.origin === OPS_ORIGIN;
  } catch {
    return false;
  }
}

function isKnownExternalHost(hostname) {
  const host = hostname.toLowerCase();
  return (
    host === "neontrip.de" ||
    host.endsWith(".neontrip.de") ||
    host === "trello.com" ||
    host.endsWith(".trello.com") ||
    host === "shopify.com" ||
    host.endsWith(".shopify.com") ||
    host.endsWith(".myshopify.com") ||
    host === "easybill.de" ||
    host.endsWith(".easybill.de")
  );
}

async function openExternalSecurely(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return;
  }
  if (parsed.protocol !== "https:") return;
  if (isKnownExternalHost(parsed.hostname)) {
    await shell.openExternal(parsed.toString());
    return;
  }
  const result = await dialog.showMessageBox(mainWindow, {
    type: "question",
    buttons: ["Abbrechen", "Im Browser öffnen"],
    defaultId: 0,
    cancelId: 0,
    title: "Externer Link",
    message: "Diesen Link im Standardbrowser öffnen?",
    detail: parsed.hostname,
  });
  if (result.response === 1) await shell.openExternal(parsed.toString());
}

function focusMainWindow() {
  if (!mainWindow) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function updateTrayMenu() {
  if (!tray) return;
  const loginAtStartup = app.getLoginItemSettings().openAtLogin;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Telefoniefenster anzeigen", click: focusMainWindow },
      {
        label: "Bei Anmeldung öffnen",
        type: "checkbox",
        checked: loginAtStartup,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
          updateTrayMenu();
        },
      },
      { type: "separator" },
      {
        label: "Telefonie beenden",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
}

function createApplicationMenu() {
  const loginAtStartup = app.getLoginItemSettings().openAtLogin;
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { label: "Telefoniefenster anzeigen", click: focusMainWindow },
          {
            label: "Bei Anmeldung öffnen",
            type: "checkbox",
            checked: loginAtStartup,
            click: (item) => {
              app.setLoginItemSettings({ openAtLogin: item.checked });
              createApplicationMenu();
              updateTrayMenu();
            },
          },
          { type: "separator" },
          { role: "about" },
          { type: "separator" },
          {
            label: "Telefonie beenden",
            click: () => {
              isQuitting = true;
              app.quit();
            },
          },
        ],
      },
      {
        label: "Bearbeiten",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "Ansicht",
        submenu: [
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
    ]),
  );
}

function configureSession(appSession) {
  appSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details?.requestingUrl || webContents.getURL();
    const allowed = isOpsUrl(requestingUrl);
    callback(allowed && (permission === "media" || permission === "notifications"));
  });
  appSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const allowed = isOpsUrl(requestingOrigin);
    return allowed && (permission === "media" || permission === "notifications");
  });
  appSession.setCertificateVerifyProc((request, callback) => {
    callback(request.verificationResult === "net::OK" ? 0 : -2);
  });
}

function installNavigationGuards(contents) {
  contents.on("will-navigate", (event, url) => {
    if (isAllowedAppUrl(url)) return;
    event.preventDefault();
    void openExternalSecurely(url);
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAppUrl(url)) return { action: "allow" };
    void openExternalSecurely(url);
    return { action: "deny" };
  });
}

function createMainWindow() {
  if (mainWindow) return mainWindow;

  const appSession = session.fromPartition(PERSISTENT_PARTITION);
  configureSession(appSession);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1050,
    minHeight: 700,
    title: "NEONTRIP Telefonie",
    show: false,
    webPreferences: {
      partition: PERSISTENT_PARTITION,
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      nativeWindowOpen: true,
    },
  });

  mainWindow.webContents.on("did-start-loading", () => {
    tray?.setToolTip("NEONTRIP Telefonie · Verbindung wird hergestellt");
  });
  mainWindow.webContents.on("did-stop-loading", () => {
    tray?.setToolTip("NEONTRIP Telefonie · im Hintergrund erreichbar");
  });
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    tray?.setToolTip(`NEONTRIP Telefonie · Verbindung unterbrochen (${errorDescription})`);
    if (!mainWindow.isVisible()) return;
    void dialog.showMessageBox(mainWindow, {
      type: "warning",
      buttons: ["Erneut versuchen"],
      title: "OPS nicht erreichbar",
      message: "Die Verbindung zu NEONTRIP OPS ist unterbrochen.",
      detail: validatedURL,
    }).then(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(OPS_ENTRYPOINT);
    });
  });
  mainWindow.on("page-title-updated", (event) => {
    event.preventDefault();
    mainWindow.setTitle("NEONTRIP Telefonie");
  });
  mainWindow.on("close", (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();
    tray?.setToolTip("NEONTRIP Telefonie · im Hintergrund erreichbar");
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(
    isDevelopment && process.env.NEONTRIP_OPS_URL
      ? process.env.NEONTRIP_OPS_URL
      : OPS_ENTRYPOINT,
  );
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  return mainWindow;
}

function createTray() {
  if (tray) return;
  const icon = nativeImage.createFromDataURL(
    "data:image/svg+xml;charset=utf-8," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><rect x="1" y="1" width="16" height="16" rx="4" fill="#21714d"/><path d="M5 6.4c.4-.8 1.2-1.1 2-.7l1.2.7c.5.3.7.9.4 1.4l-.5.8c.8 1.1 1.8 2.1 3 2.9l.8-.5c.5-.3 1.1-.1 1.4.4l.7 1.2c.4.8.1 1.6-.7 2-1 .5-2.2.4-3.1-.1a13.3 13.3 0 0 1-5.7-5.7c-.5-.9-.6-2.1-.1-3.1Z" fill="#fff"/></svg>',
      ),
  );
  tray = new Tray(icon);
  tray.setTitle("NEONTRIP");
  tray.setToolTip("NEONTRIP Telefonie · wird gestartet");
  tray.on("click", focusMainWindow);
  updateTrayMenu();
}

app.on("web-contents-created", (_event, contents) => {
  installNavigationGuards(contents);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => focusMainWindow());
  app.whenReady().then(() => {
    app.setAppUserModelId("de.neontrip.ops.telephony");
    createApplicationMenu();
    createTray();
    createMainWindow();
    powerMonitor.on("resume", () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      tray?.setToolTip("NEONTRIP Telefonie · Netzwerk nach Aufwachen wird geprüft");
    });
    app.on("activate", focusMainWindow);
  });
  app.on("before-quit", () => {
    isQuitting = true;
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
