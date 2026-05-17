import { execFileSync } from "node:child_process";
import { request, ProxyAgent } from "undici";

const HEADER_API_TOKEN = "X-Api-Token";
const SET_CLIPBOARD_PATH = "/api_set_clipboard.php";
const GET_CLIPBOARD_PATH = "/api_get_clipboard.php";

export class ApiError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "ApiError";
    this.statusCode = options.statusCode;
    this.errorCode = options.errorCode;
    this.cause = options.cause;
  }
}

export class ApiClient {
  constructor({ serverUrl, apiToken, timeoutMs, proxyMode = "none", proxyUrl = "" }) {
    this.serverUrl = serverUrl;
    this.apiToken = apiToken;
    this.timeoutMs = timeoutMs;
    this.proxyMode = proxyMode;
    this.proxyUrl = proxyUrl;
    this.dispatcher = createProxyDispatcher({ serverUrl, proxyMode, proxyUrl });
  }

  async uploadClipboard(payload) {
    const formBody = buildFormBody({
      content_type: String(payload.contentType || "text"),
      content: normalizeRequestText(payload.content),
      mime_type: payload.mimeType ? String(payload.mimeType) : undefined
    });

    const response = await this.#send({
      method: "POST",
      path: SET_CLIPBOARD_PATH,
      body: formBody,
      headers: {
        "content-type": "application/x-www-form-urlencoded; charset=utf-8"
      }
    });

    if (response.json?.success === false) {
      throw buildApiError(response.json, response.statusCode, response.statusMessage);
    }
  }

  async fetchClipboard() {
    const response = await this.#send({
      method: "GET",
      path: GET_CLIPBOARD_PATH
    });

    if (!response.json || response.json.success === false) {
      throw buildApiError(response.json, response.statusCode, response.statusMessage);
    }

    return {
      contentType: String(response.json.content_type || ""),
      content: String(response.json.content || ""),
      mimeType: normalizeOptionalString(response.json.mime_type),
      updatedAt: normalizeOptionalString(response.json.updated_at)
    };
  }

  async #send({ method, path, body, headers = {} }) {
    let response;
    try {
      response = await request(buildEndpoint(this.serverUrl, path), {
        method,
        body,
        dispatcher: this.dispatcher,
        headers: {
          ...headers,
          [HEADER_API_TOKEN]: this.apiToken
        },
        bodyTimeout: this.timeoutMs,
        headersTimeout: this.timeoutMs
      });
    } catch (error) {
      throw new ApiError(resolveNetworkError(error), { cause: error });
    }

    const text = await response.body.text();
    const json = parseJson(text);

    if (!response.statusCode || response.statusCode < 200 || response.statusCode >= 300) {
      throw buildApiError(json, response.statusCode, response.statusMessage);
    }

    return {
      statusCode: response.statusCode,
      statusMessage: response.statusMessage,
      json
    };
  }
}

function buildFormBody(fields) {
  return Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== null)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(normalizeRequestText(value))}`)
    .join("&");
}

function normalizeRequestText(value) {
  if (typeof value === "string") {
    return value;
  }
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    return Buffer.from(value).toString("utf8");
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeRequestText(item)).filter(Boolean).join("\n");
  }
  if (value === undefined || value === null) {
    return "";
  }
  return String(value);
}

function buildEndpoint(serverUrl, apiPath) {
  return `${serverUrl.replace(/\/+$/, "")}${apiPath}`;
}

function createProxyDispatcher({ serverUrl, proxyMode, proxyUrl }) {
  if (proxyMode === "manual") {
    return new ProxyAgent(normalizeProxyUrl(proxyUrl));
  }

  if (proxyMode === "system") {
    const systemProxy = getWindowsSystemProxyForUrl(serverUrl);
    return systemProxy ? new ProxyAgent(systemProxy) : undefined;
  }

  return undefined;
}

function normalizeProxyUrl(value) {
  const proxy = String(value || "").trim();
  if (!proxy) {
    throw new ApiError("Proxy server is empty.");
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(proxy)) {
    return proxy;
  }
  return `http://${proxy}`;
}

function getWindowsSystemProxyForUrl(serverUrl) {
  if (process.platform !== "win32") {
    return null;
  }

  const settings = readWindowsInternetSettings();
  if (!settings.proxyEnable || !settings.proxyServer) {
    return null;
  }

  const targetScheme = getUrlScheme(serverUrl);
  const selected = selectProxyServer(settings.proxyServer, targetScheme);
  return selected ? normalizeProxyUrl(selected) : null;
}

function readWindowsInternetSettings() {
  try {
    const output = execFileSync("reg", [
      "query",
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
      "/v",
      "ProxyEnable"
    ], { encoding: "utf8", windowsHide: true });
    const proxyEnable = /ProxyEnable\s+REG_DWORD\s+0x1/i.test(output);

    let proxyServer = "";
    try {
      const serverOutput = execFileSync("reg", [
        "query",
        "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
        "/v",
        "ProxyServer"
      ], { encoding: "utf8", windowsHide: true });
      proxyServer = parseRegString(serverOutput, "ProxyServer");
    } catch {}

    return { proxyEnable, proxyServer };
  } catch {
    return { proxyEnable: false, proxyServer: "" };
  }
}

function parseRegString(output, name) {
  const line = output.split(/\r?\n/).find((item) => item.includes(name));
  if (!line) {
    return "";
  }
  const parts = line.trim().split(/\s{2,}/);
  return parts[parts.length - 1] || "";
}

function selectProxyServer(proxyServer, targetScheme) {
  const value = String(proxyServer || "").trim();
  if (!value) {
    return "";
  }
  if (!value.includes("=")) {
    return value;
  }

  const entries = Object.fromEntries(
    value
      .split(";")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const index = item.indexOf("=");
        return index > 0 ? [item.slice(0, index).toLowerCase(), item.slice(index + 1)] : ["", item];
      })
  );

  return entries[targetScheme] || entries.http || entries.https || "";
}

function getUrlScheme(serverUrl) {
  try {
    return new URL(serverUrl).protocol.replace(":", "").toLowerCase();
  } catch {
    return "https";
  }
}

function parseJson(text) {
  if (!text || !text.trim()) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function normalizeOptionalString(value) {
  const text = String(value || "").trim();
  return text || null;
}

function buildApiError(json, statusCode, fallback) {
  const errorCode = String(json?.error || "");
  const message = String(json?.message || "");

  if (message && !message.toLowerCase().includes("method_not_allowed")) {
    return new ApiError(message, { statusCode, errorCode });
  }

  if (errorCode === "missing_token" || errorCode === "invalid_token") {
    return new ApiError("API Token is invalid or missing.", { statusCode, errorCode });
  }
  if (errorCode === "token_inactive" || errorCode === "token_expired") {
    return new ApiError("API Token is inactive or expired.", { statusCode, errorCode });
  }
  if (statusCode === 401 || statusCode === 403) {
    return new ApiError("Authentication failed. Check your API Token.", { statusCode, errorCode });
  }
  if (statusCode === 405) {
    return new ApiError("Request method is not allowed by the server.", { statusCode, errorCode });
  }
  if (statusCode >= 500) {
    return new ApiError("Server error. The client will retry later.", { statusCode, errorCode });
  }
  if (!json) {
    return new ApiError("Server returned an empty or invalid JSON response.", { statusCode, errorCode });
  }
  return new ApiError(fallback || "Request failed.", { statusCode, errorCode });
}

function resolveNetworkError(error) {
  if (error?.code === "UND_ERR_HEADERS_TIMEOUT" || error?.code === "UND_ERR_BODY_TIMEOUT") {
    return "Network request timed out. Check server address or proxy settings.";
  }
  if (error?.code === "ENOTFOUND") {
    return "Server host could not be resolved.";
  }
  if (error?.code === "ECONNREFUSED") {
    return "Server refused the connection. Check server address or proxy settings.";
  }
  if (error?.code === "UND_ERR_CONNECT_TIMEOUT") {
    return "Connect timed out. Check server address or proxy settings.";
  }
  return error?.message || "Network request failed.";
}



