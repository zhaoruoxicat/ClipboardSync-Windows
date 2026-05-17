const form = document.querySelector("#settingsForm");
const statusText = document.querySelector("#statusText");
const runningBadge = document.querySelector("#runningBadge");
const message = document.querySelector("#message");

const fields = {
  serverUrl: document.querySelector("#serverUrl"),
  apiToken: document.querySelector("#apiToken"),
  pollIntervalSeconds: document.querySelector("#pollIntervalSeconds"),
  autoUpload: document.querySelector("#autoUpload"),
  autoDownload: document.querySelector("#autoDownload"),
  autoStart: document.querySelector("#autoStart"),
  proxyMode: document.querySelector("#proxyMode"),
  proxyUrl: document.querySelector("#proxyUrl"),
  proxyUrlRow: document.querySelector("#proxyUrlRow")
};

function updateProxyControls() {
  const manual = fields.proxyMode.value === "manual";
  fields.proxyUrlRow.style.display = manual ? "block" : "none";
  fields.proxyUrl.disabled = !manual;
}

function ensureBridge() {
  if (!window.clipboardSync || typeof window.clipboardSync.getConfig !== "function") {
    throw new Error("设置通信接口未加载，请退出托盘程序后重新启动。");
  }
}

function applyState(state) {
  const config = state.config || {};
  fields.serverUrl.value = config.serverUrl || "";
  fields.apiToken.value = config.apiToken || "";
  fields.pollIntervalSeconds.value = config.pollIntervalSeconds || 15;
  fields.autoUpload.checked = Boolean(config.autoUpload);
  fields.autoDownload.checked = Boolean(config.autoDownload);
  fields.autoStart.checked = Boolean(config.autoStart);
  fields.proxyMode.value = config.proxyMode || "none";
  fields.proxyUrl.value = config.proxyUrl || "";
  updateProxyControls();

  statusText.textContent = `配置文件：${state.configPath || "未知"}`;
  runningBadge.textContent = state.running ? "运行中" : "未运行";
  runningBadge.classList.toggle("running", state.running);
}

async function load() {
  try {
    ensureBridge();
    const state = await window.clipboardSync.getConfig();
    applyState(state);
    showMessage("", "");
  } catch (error) {
    statusText.textContent = "配置加载失败";
    runningBadge.textContent = "异常";
    runningBadge.classList.remove("running");
    showMessage(formatError(error), "error");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  showMessage("正在保存...", "");

  try {
    ensureBridge();
    const state = await window.clipboardSync.saveConfig({
      serverUrl: fields.serverUrl.value,
      apiToken: fields.apiToken.value,
      pollIntervalSeconds: Number(fields.pollIntervalSeconds.value),
      autoUpload: fields.autoUpload.checked,
      autoDownload: fields.autoDownload.checked,
      autoStart: fields.autoStart.checked,
      proxyMode: fields.proxyMode.value,
      proxyUrl: fields.proxyUrl.value
    });
    applyState(state);
    showMessage("设置已保存。", "ok");
  } catch (error) {
    showMessage(formatError(error), "error");
  }
});

bindAction("#uploadNow", async () => {
  ensureBridge();
  await window.clipboardSync.uploadNow();
  showMessage("已执行本机剪切板同步到云。", "ok");
});

bindAction("#downloadNow", async () => {
  ensureBridge();
  await window.clipboardSync.downloadNow();
  showMessage("已执行获取云剪切板写入本机。", "ok");
});

bindAction("#openServer", async () => {
  ensureBridge();
  await window.clipboardSync.openServer();
  showMessage("已打开服务器地址。", "ok");
});

bindAction("#testConnection", async () => {
  ensureBridge();
  const result = await window.clipboardSync.testConnection();
  showMessage(`连接成功：${result.contentType}${result.updatedAt ? `，更新时间 ${result.updatedAt}` : ""}`, "ok");
});

function bindAction(selector, action) {
  const element = document.querySelector(selector);
  if (!element) {
    return;
  }
  element.addEventListener("click", async () => {
    try {
      await action();
    } catch (error) {
      showMessage(formatError(error), "error");
    }
  });
}

function showMessage(text, type) {
  message.textContent = text;
  message.className = `message ${type || ""}`;
}

function formatError(error) {
  return String(error?.message || error || "操作失败。");
}

fields.proxyMode.addEventListener("change", updateProxyControls);
load();

