const path = require("node:path");
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, Notification, shell, Tray } = require("electron");

let tray = null;
let settingsWindow = null;
let engine = null;
let currentConfig = null;
let currentConfigPath = null;
let configCreated = false;
let modules = null;
let logger = consoleLogger();

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
}

app.setName("Clipboard Sync");

app.on("second-instance", () => {
  showSettingsWindow();
});

app.whenReady().then(async () => {
  await bootstrap();
});

app.on("window-all-closed", () => {});

app.on("before-quit", () => {
  stopEngine();
});

async function bootstrap() {
  try {
    modules = await loadModules();
    logger = modules.createLogger("electron");
    await reloadConfig();
    createTray();
    setupIpc();

    if (modules.isRuntimeConfigReady(currentConfig)) {
      startEngine().catch((error) => notify("同步启动失败", formatUserError(error)));
    } else {
      showSettingsWindow();
      notify("请先完成设置", "填写服务器地址和 API Token 后即可开始同步。");
    }
  } catch (error) {
    dialog.showErrorBox("启动失败", error.message);
    app.quit();
  }
}

async function loadModules() {
  const [api, clipboard, config, log, sync] = await Promise.all([
    import("./api.js"),
    import("./clipboard.js"),
    import("./config.js"),
    import("./logger.js"),
    import("./sync-engine.js")
  ]);
  return {
    ApiClient: api.ApiClient,
    ClipboardTextStore: clipboard.ClipboardTextStore,
    isRuntimeConfigReady: config.isRuntimeConfigReady,
    loadConfig: config.loadConfig,
    saveConfig: config.saveConfig,
    validateRuntimeConfig: config.validateRuntimeConfig,
    createLogger: log.createLogger,
    setLogLevel: log.setLogLevel,
    SyncEngine: sync.SyncEngine
  };
}

async function reloadConfig() {
  const loaded = await modules.loadConfig(currentConfigPath || undefined);
  currentConfig = loaded.config;
  currentConfigPath = loaded.configPath;
  configCreated = loaded.created;
  modules.setLogLevel(currentConfig.logLevel);
  applyAutoStart(currentConfig.autoStart);
}

function applyAutoStart(enabled) {
  app.setLoginItemSettings({
    openAtLogin: Boolean(enabled),
    path: process.execPath
  });
}

function getAutoStartEnabled() {
  return app.getLoginItemSettings().openAtLogin;
}

async function startEngine() {
  stopEngine();
  modules.validateRuntimeConfig(currentConfig);
  const apiClient = new modules.ApiClient({
    serverUrl: currentConfig.serverUrl,
    apiToken: currentConfig.apiToken,
    timeoutMs: currentConfig.requestTimeoutMs,
    proxyMode: currentConfig.proxyMode,
    proxyUrl: currentConfig.proxyUrl
  });
  engine = new modules.SyncEngine({
    config: currentConfig,
    apiClient,
    clipboardStore: createElectronClipboardStore(),
    logger: modules.createLogger("sync")
  });
  await engine.start();
  updateTrayMenu();
}

function createElectronClipboardStore() {
  return {
    readText: async () => readClipboardTextSafely(),
    writeText: async (text) => clipboard.writeText(String(text || "")),
    readItem: async () => readClipboardItemSafely(),
    writeItem: async (item) => writeClipboardItemSafely(item)
  };
}

function readClipboardItemSafely() {
  const image = clipboard.readImage("clipboard");
  if (image && !image.isEmpty()) {
    const png = image.toPNG();
    if (png && png.length > 0) {
      return {
        contentType: "image",
        content: png.toString("base64"),
        mimeType: "image/png"
      };
    }
  }

  const text = readClipboardTextSafely();
  if (text) {
    return {
      contentType: "text",
      content: text,
      mimeType: "text/plain"
    };
  }

  return null;
}

function writeClipboardItemSafely(item) {
  if (!item) {
    return;
  }

  if (item.contentType === "image") {
    const imageBuffer = Buffer.from(String(item.content || ""), "base64");
    const image = nativeImage.createFromBuffer(imageBuffer);
    if (image.isEmpty()) {
      throw new Error("云剪切板图片内容无法解析。");
    }
    clipboard.writeImage(image);
    return;
  }

  if (item.contentType === "text") {
    clipboard.writeText(String(item.content || ""));
  }
}

function readClipboardTextSafely() {
  const plainText = clipboard.readText("clipboard") || clipboard.readText() || "";
  if (plainText) {
    return plainText;
  }

  const html = clipboard.readHTML("clipboard") || "";
  if (html) {
    return htmlToText(html);
  }

  return "";
}

function htmlToText(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
}

function stopEngine() {
  if (engine) {
    engine.stop();
    engine = null;
  }
  updateTrayMenu();
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip("剪切板同步");
  tray.on("click", () => showSettingsWindow());
  updateTrayMenu();
}

function createTrayIcon() {
  return loadIconFromAssets("tray.ico", 16) || loadFallbackIcon(16);
}

function createWindowIcon() {
  return loadIconFromAssets("icon.ico", 32) || loadIconFromAssets("tray.ico", 32) || loadFallbackIcon(32);
}

function loadIconFromAssets(fileName, size) {
  const iconPath = path.resolve(__dirname, "..", "assets", fileName);
  const icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) {
    return null;
  }
  return size ? icon.resize({ width: size, height: size }) : icon;
}

function loadFallbackIcon(size = 16) {
  const svg = encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <rect width="64" height="64" rx="14" fill="#2563eb"/>
      <path d="M22 14h20a4 4 0 0 1 4 4v32a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" fill="#fff" opacity=".95"/>
      <path d="M25 13h14a3 3 0 0 1 3 3v5H22v-5a3 3 0 0 1 3-3z" fill="#bfdbfe"/>
      <path d="M25 31h14M25 39h10" stroke="#2563eb" stroke-width="4" stroke-linecap="round"/>
    </svg>
  `);
  return nativeImage.createFromDataURL(`data:image/svg+xml;charset=utf-8,${svg}`).resize({ width: size, height: size });
}

function updateTrayMenu() {
  if (!tray) {
    return;
  }
  const ready = Boolean(engine);
  const configured = modules ? modules.isRuntimeConfigReady(currentConfig || {}) : false;
  const menu = Menu.buildFromTemplate([
    {
      label: "本机剪切板同步到云",
      enabled: ready,
      click: () => runManualUpload()
    },
    {
      label: "获取云剪切板写入本机",
      enabled: ready,
      click: () => runManualDownload()
    },
    { type: "separator" },
    {
      label: "退出",
      click: () => app.quit()
    },
    {
      label: "设置",
      click: () => showSettingsWindow()
    },
    {
      label: "打开",
      enabled: configured,
      click: () => openServerUrl()
    }
  ]);
  tray.setContextMenu(menu);
}

async function runManualUpload() {
  try {
    ensureEngineReady();
    const result = await engine.uploadCurrentClipboard();
    notify("本机剪切板同步到云", result.message);
  } catch (error) {
    notify("上传失败", formatUserError(error));
  }
}

async function runManualDownload() {
  try {
    ensureEngineReady();
    const result = await engine.downloadCloudClipboard({ manual: true });
    notify("获取云剪切板写入本机", result.message);
  } catch (error) {
    notify("下载失败", formatUserError(error));
  }
}

function ensureEngineReady() {
  if (!engine) {
    throw new Error("请先在设置中填写服务器地址和 API Token。");
  }
}

async function openServerUrl() {
  if (!currentConfig?.serverUrl) {
    showSettingsWindow();
    return;
  }
  await shell.openExternal(currentConfig.serverUrl);
}

function showSettingsWindow() {
  if (settingsWindow) {
    settingsWindow.show();
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 650,
    height: 850,
    minWidth: 550,
    minHeight: 800,
    show: false,
    title: "剪切板同步设置",
    icon: createWindowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  settingsWindow.loadFile(path.join(__dirname, "ui", "settings.html"));
  settingsWindow.once("ready-to-show", () => settingsWindow?.show());
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

function setupIpc() {
  ipcMain.handle("config:get", () => ({
    config: { ...currentConfig, autoStart: getAutoStartEnabled() },
    configPath: currentConfigPath,
    configCreated,
    running: Boolean(engine)
  }));

  ipcMain.handle("config:save", async (_event, nextConfig) => {
    currentConfig = await modules.saveConfig({ ...currentConfig, ...nextConfig }, currentConfigPath);
    modules.setLogLevel(currentConfig.logLevel);
    applyAutoStart(currentConfig.autoStart);
    currentConfig = { ...currentConfig, autoStart: getAutoStartEnabled() };
    configCreated = false;

    if (modules.isRuntimeConfigReady(currentConfig)) {
      await startEngine();
      notify("设置已保存", "剪切板同步已按新配置运行。");
    } else {
      stopEngine();
      notify("设置已保存", "请填写服务器地址和 API Token。");
    }

    return {
      config: { ...currentConfig, autoStart: getAutoStartEnabled() },
      configPath: currentConfigPath,
      running: Boolean(engine)
    };
  });

  ipcMain.handle("action:upload", async () => {
    await runManualUpload();
  });

  ipcMain.handle("action:download", async () => {
    await runManualDownload();
  });

  ipcMain.handle("action:open-server", async () => {
    await openServerUrl();
  });

  ipcMain.handle("action:test-connection", async () => {
    if (!modules.isRuntimeConfigReady(currentConfig)) {
      throw new Error("请先填写服务器地址和 API Token。");
    }
    const apiClient = new modules.ApiClient({
      serverUrl: currentConfig.serverUrl,
      apiToken: currentConfig.apiToken,
      timeoutMs: currentConfig.requestTimeoutMs,
      proxyMode: currentConfig.proxyMode,
      proxyUrl: currentConfig.proxyUrl
    });
    const payload = await apiClient.fetchClipboard();
    return {
      ok: true,
      contentType: payload.contentType || "unknown",
      updatedAt: payload.updatedAt || ""
    };
  });
}

function formatUserError(error) {
  const message = String(error?.message || error || "操作失败。");
  if (message.includes("chunk") && message.includes("Array")) {
    return `上传数据格式异常：${message}`;
  }
  if (message.includes("Network request failed") || message.includes("timed out") || message.includes("Timeout")) {
    return "网络连接失败，请检查服务器地址和代理设置。";
  }
  return message;
}

function notify(title, body) {
  logger.info(title, { message: body });
  if (Notification.isSupported()) {
    new Notification({ title: String(title || "剪切板同步"), body: String(body || "") }).show();
  }
}

function consoleLogger() {
  return {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {}
  };
}
















