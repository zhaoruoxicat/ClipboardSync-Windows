import { ApiClient } from "./api.js";
import { ClipboardTextStore } from "./clipboard.js";
import { ConfigError, loadConfig, validateRuntimeConfig } from "./config.js";
import { createLogger, setLogLevel } from "./logger.js";
import { SyncEngine } from "./sync-engine.js";

const bootstrapLogger = createLogger("bootstrap");

async function main() {
  const requestedConfigPath = getConfigPathFromArgs(process.argv.slice(2));
  const { config, configPath, created } = await loadConfig(requestedConfigPath);
  setLogLevel(config.logLevel);
  const logger = createLogger("app");

  if (created) {
    logger.warn("config template created; edit it before starting sync", { path: configPath });
    return;
  }

  validateRuntimeConfig(config);
  logger.info("config loaded", { path: configPath });

  const apiClient = new ApiClient({
    serverUrl: config.serverUrl,
    apiToken: config.apiToken,
    timeoutMs: config.requestTimeoutMs
  });
  const clipboardStore = new ClipboardTextStore();
  const engine = new SyncEngine({
    config,
    apiClient,
    clipboardStore,
    logger: createLogger("sync")
  });

  const shutdown = () => {
    engine.stop();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("uncaughtException", (error) => {
    logger.error("uncaught exception", { error: error.message });
    engine.stop();
    process.exit(1);
  });
  process.on("unhandledRejection", (reason) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    logger.error("unhandled rejection", { error: message });
  });

  await engine.start();
}

function getConfigPathFromArgs(args) {
  const configIndex = args.findIndex((arg) => arg === "--config" || arg === "-c");
  if (configIndex >= 0) {
    return args[configIndex + 1];
  }
  const inline = args.find((arg) => arg.startsWith("--config="));
  if (inline) {
    return inline.slice("--config=".length);
  }
  return undefined;
}

main().catch((error) => {
  if (error instanceof ConfigError) {
    bootstrapLogger.error(error.message);
  } else {
    bootstrapLogger.error("startup failed", { error: error.message });
  }
  process.exitCode = 1;
});
