import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";

export const DEFAULT_CONFIG = Object.freeze({
  serverUrl: "https://example.com",
  apiToken: "your-token",
  autoUpload: true,
  autoDownload: true,
  autoStart: false,
  clipboardCheckIntervalMs: 1000,
  pollIntervalSeconds: 15,
  minPollIntervalSeconds: 5,
  maxBackoffSeconds: 120,
  suppressAfterCloudWriteMs: 1500,
  requestTimeoutMs: 10000,
  logLevel: "info",
  proxyMode: "none",
  proxyUrl: ""
});

const PROXY_MODES = new Set(["none", "manual", "system"]);

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

export function getDefaultConfigPath() {
  const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
  return path.join(appData, "ClipboardSync", "config.json");
}

export async function loadConfig(configPath = getDefaultConfigPath()) {
  await mkdir(path.dirname(configPath), { recursive: true });

  let raw;
  try {
    raw = await readFile(configPath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
    await saveConfig(DEFAULT_CONFIG, configPath);
    return {
      config: normalizeConfig(DEFAULT_CONFIG),
      configPath,
      created: true
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(stripBom(raw));
  } catch {
    throw new ConfigError(`Config file is not valid JSON: ${configPath}`);
  }

  return {
    config: normalizeConfig({ ...DEFAULT_CONFIG, ...parsed }),
    configPath,
    created: false
  };
}

export async function saveConfig(config, configPath = getDefaultConfigPath()) {
  await mkdir(path.dirname(configPath), { recursive: true });
  const normalized = normalizeConfig({ ...DEFAULT_CONFIG, ...config });
  await writeFile(configPath, `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return normalized;
}

export function normalizeConfig(config) {
  const proxyMode = String(config.proxyMode || DEFAULT_CONFIG.proxyMode).trim().toLowerCase();
  const normalized = {
    ...config,
    serverUrl: String(config.serverUrl || "").trim().replace(/\/+$/, ""),
    apiToken: String(config.apiToken || "").trim(),
    autoUpload: Boolean(config.autoUpload),
    autoDownload: Boolean(config.autoDownload),
    autoStart: Boolean(config.autoStart),
    clipboardCheckIntervalMs: clampInteger(config.clipboardCheckIntervalMs, 500, 60_000, DEFAULT_CONFIG.clipboardCheckIntervalMs),
    minPollIntervalSeconds: clampInteger(config.minPollIntervalSeconds, 5, 3600, DEFAULT_CONFIG.minPollIntervalSeconds),
    pollIntervalSeconds: clampInteger(config.pollIntervalSeconds, 5, 3600, DEFAULT_CONFIG.pollIntervalSeconds),
    maxBackoffSeconds: clampInteger(config.maxBackoffSeconds, 5, 3600, DEFAULT_CONFIG.maxBackoffSeconds),
    suppressAfterCloudWriteMs: clampInteger(config.suppressAfterCloudWriteMs, 500, 60_000, DEFAULT_CONFIG.suppressAfterCloudWriteMs),
    requestTimeoutMs: clampInteger(config.requestTimeoutMs, 1000, 120_000, DEFAULT_CONFIG.requestTimeoutMs),
    logLevel: String(config.logLevel || DEFAULT_CONFIG.logLevel).trim().toLowerCase(),
    proxyMode: PROXY_MODES.has(proxyMode) ? proxyMode : DEFAULT_CONFIG.proxyMode,
    proxyUrl: String(config.proxyUrl || "").trim()
  };

  normalized.pollIntervalSeconds = Math.max(normalized.pollIntervalSeconds, normalized.minPollIntervalSeconds);
  normalized.maxBackoffSeconds = Math.max(normalized.maxBackoffSeconds, normalized.pollIntervalSeconds);

  return normalized;
}

export function isRuntimeConfigReady(config) {
  return Boolean(
    config.serverUrl &&
      config.serverUrl !== DEFAULT_CONFIG.serverUrl &&
      config.apiToken &&
      config.apiToken !== DEFAULT_CONFIG.apiToken
  );
}

export function validateRuntimeConfig(config) {
  if (!config.serverUrl || config.serverUrl === DEFAULT_CONFIG.serverUrl) {
    throw new ConfigError("Please set serverUrl in the config file.");
  }
  if (!config.apiToken || config.apiToken === DEFAULT_CONFIG.apiToken) {
    throw new ConfigError("Please set apiToken in the config file.");
  }
  if (config.proxyMode === "manual" && !config.proxyUrl) {
    throw new ConfigError("Please set proxyUrl or choose another proxy mode.");
  }
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function clampInteger(value, min, max, fallback) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(Math.max(number, min), max);
}

