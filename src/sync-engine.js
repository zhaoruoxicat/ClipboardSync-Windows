import crypto from "node:crypto";

export class SyncEngine {
  constructor({ config, apiClient, clipboardStore, logger }) {
    this.config = config;
    this.apiClient = apiClient;
    this.clipboardStore = clipboardStore;
    this.logger = logger;

    this.localTimer = null;
    this.cloudTimer = null;
    this.running = false;
    this.uploadInFlight = false;
    this.downloadInFlight = false;
    this.failureCount = 0;
    this.currentPollIntervalSeconds = config.pollIntervalSeconds;

    this.suppressLocalUntil = 0;
    this.lastLocalHash = null;
    this.lastUploadedHash = null;
    this.lastCloudHash = null;
  }

  async start() {
    if (this.running) {
      return;
    }
    this.running = true;
    this.logger.info("sync engine started", {
      autoUpload: this.config.autoUpload,
      autoDownload: this.config.autoDownload,
      localMs: this.config.clipboardCheckIntervalMs,
      pollSec: this.config.pollIntervalSeconds
    });

    if (this.config.autoUpload) {
      await this.checkLocalClipboard().catch((error) => {
        this.logger.error("initial local clipboard check failed", { error: error.message });
      });
      this.localTimer = setInterval(() => {
        this.checkLocalClipboard().catch((error) => {
          this.logger.error("local clipboard check failed", { error: error.message });
        });
      }, this.config.clipboardCheckIntervalMs);
    }

    if (this.config.autoDownload) {
      await this.pollCloudClipboard().catch((error) => {
        this.logger.error("initial cloud clipboard poll failed", { error: error.message });
      });
    }
  }

  stop() {
    this.running = false;
    if (this.localTimer) {
      clearInterval(this.localTimer);
      this.localTimer = null;
    }
    if (this.cloudTimer) {
      clearTimeout(this.cloudTimer);
      this.cloudTimer = null;
    }
    this.logger.info("sync engine stopped");
  }

  async checkLocalClipboard() {
    if (!this.running || this.uploadInFlight) {
      return;
    }
    if (Date.now() < this.suppressLocalUntil) {
      return;
    }

    const item = await this.readLocalClipboardItem();
    if (!item) {
      return;
    }

    const hash = hashClipboardItem(item);
    if (hash === this.lastLocalHash || hash === this.lastUploadedHash) {
      return;
    }

    this.lastLocalHash = hash;
    await this.uploadClipboardItem(item, hash);
  }

  async uploadCurrentClipboard() {
    if (this.uploadInFlight) {
      return { ok: false, message: "上传正在进行中。" };
    }

    const item = await this.readLocalClipboardItem();
    if (!item) {
      return { ok: false, message: "当前本机剪切板没有可同步的文本或图片。" };
    }

    const hash = hashClipboardItem(item);
    await this.uploadClipboardItem(item, hash);
    return {
      ok: true,
      message: item.contentType === "image" ? "本机图片剪切板已同步到云。" : "本机文本剪切板已同步到云。",
      hash: shortHash(hash),
      type: item.contentType,
      length: item.content.length
    };
  }

  async uploadClipboardItem(item, hash) {
    const normalized = normalizeClipboardItem(item);
    if (!normalized) {
      return;
    }

    const normalizedHash = hash || hashClipboardItem(normalized);
    this.uploadInFlight = true;
    try {
      await this.apiClient.uploadClipboard({
        contentType: normalized.contentType,
        content: normalized.content,
        mimeType: normalized.mimeType
      });
      this.lastLocalHash = normalizedHash;
      this.lastUploadedHash = normalizedHash;
      this.logger.info("local clipboard uploaded", {
        type: normalized.contentType,
        length: normalized.content.length,
        hash: shortHash(normalizedHash)
      });
    } catch (error) {
      this.logger.error("upload failed", { error: error.message });
      throw error;
    } finally {
      this.uploadInFlight = false;
    }
  }

  async downloadCloudClipboard({ manual = false } = {}) {
    if (this.downloadInFlight) {
      return { ok: false, message: "下载正在进行中。" };
    }

    this.downloadInFlight = true;
    try {
      const payload = normalizeClipboardItem(await this.apiClient.fetchClipboard());
      if (!manual) {
        this.handlePollSuccess();
      }

      if (!payload) {
        return { ok: false, message: "云剪切板为空或类型暂不支持。" };
      }

      const hash = hashClipboardItem(payload);
      if (!manual && hash === this.lastCloudHash) {
        return { ok: true, message: "云剪切板没有变化。", unchanged: true };
      }

      this.lastCloudHash = hash;
      if (!manual && hash === this.lastUploadedHash) {
        this.logger.debug("cloud clipboard matches last upload", { hash: shortHash(hash) });
        return { ok: true, message: "云剪切板与本机上次上传一致。", unchanged: true };
      }

      await this.writeLocalClipboardItem(payload);
      this.lastLocalHash = hash;
      this.suppressLocalUntil = Date.now() + this.config.suppressAfterCloudWriteMs;
      this.logger.info("cloud clipboard applied", {
        type: payload.contentType,
        length: payload.content.length,
        hash: shortHash(hash)
      });
      return {
        ok: true,
        message: payload.contentType === "image" ? "云图片剪切板已写入本机。" : "云文本剪切板已写入本机。",
        hash: shortHash(hash),
        type: payload.contentType,
        length: payload.content.length
      };
    } catch (error) {
      if (!manual) {
        this.handlePollFailure(error);
      }
      this.logger.error(manual ? "manual download failed" : "cloud poll failed", { error: error.message });
      throw error;
    } finally {
      this.downloadInFlight = false;
    }
  }

  async pollCloudClipboard() {
    if (!this.running) {
      return;
    }

    try {
      await this.downloadCloudClipboard({ manual: false });
    } finally {
      this.scheduleNextCloudPoll();
    }
  }

  async readLocalClipboardItem() {
    if (typeof this.clipboardStore.readItem === "function") {
      return normalizeClipboardItem(await this.clipboardStore.readItem());
    }

    const text = normalizeClipboardText(await this.clipboardStore.readText?.());
    return text ? { contentType: "text", content: text, mimeType: "text/plain" } : null;
  }

  async writeLocalClipboardItem(item) {
    const normalized = normalizeClipboardItem(item);
    if (!normalized) {
      return;
    }

    if (typeof this.clipboardStore.writeItem === "function") {
      await this.clipboardStore.writeItem(normalized);
      return;
    }

    if (normalized.contentType === "text") {
      await this.clipboardStore.writeText(normalized.content);
    }
  }

  handlePollSuccess() {
    if (this.failureCount > 0) {
      this.logger.info("cloud polling recovered");
    }
    this.failureCount = 0;
    this.currentPollIntervalSeconds = this.config.pollIntervalSeconds;
  }

  handlePollFailure(error) {
    this.failureCount += 1;
    this.currentPollIntervalSeconds = Math.min(
      this.config.maxBackoffSeconds,
      this.config.pollIntervalSeconds * 2 ** this.failureCount
    );
    this.logger.error("cloud poll backoff", {
      error: error.message,
      retrySec: this.currentPollIntervalSeconds
    });
  }

  scheduleNextCloudPoll() {
    if (!this.running || !this.config.autoDownload) {
      return;
    }
    if (this.cloudTimer) {
      clearTimeout(this.cloudTimer);
    }
    this.cloudTimer = setTimeout(() => {
      this.pollCloudClipboard().catch((error) => {
        this.logger.error("cloud poll crashed", { error: error.message });
        this.scheduleNextCloudPoll();
      });
    }, this.currentPollIntervalSeconds * 1000);
  }
}

export function hashText(text) {
  return crypto.createHash("sha256").update(normalizeClipboardText(text), "utf8").digest("hex");
}

export function hashClipboardItem(item) {
  const normalized = normalizeClipboardItem(item);
  if (!normalized) {
    return hashText("");
  }
  return crypto
    .createHash("sha256")
    .update(normalized.contentType, "utf8")
    .update("\0", "utf8")
    .update(normalized.mimeType || "", "utf8")
    .update("\0", "utf8")
    .update(normalized.content, "utf8")
    .digest("hex");
}

function normalizeClipboardItem(value) {
  if (!value) {
    return null;
  }

  const contentType = normalizeClipboardText(value.contentType || value.content_type).toLowerCase();
  const mimeType = normalizeClipboardText(value.mimeType || value.mime_type || (contentType === "text" ? "text/plain" : "image/png"));
  const content = normalizeClipboardText(value.content);

  if ((contentType === "text" || contentType === "image") && content) {
    return { contentType, content, mimeType };
  }

  return null;
}

function normalizeClipboardText(value) {
  if (typeof value === "string") {
    return value;
  }
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    return Buffer.from(value).toString("utf8");
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeClipboardText(item)).filter(Boolean).join("\n");
  }
  if (value === undefined || value === null) {
    return "";
  }
  return String(value);
}

function shortHash(hash) {
  return hash.slice(0, 8);
}
