import clipboard from "clipboardy";

export class ClipboardTextStore {
  async readText() {
    try {
      const value = await clipboard.read();
      return typeof value === "string" ? value : "";
    } catch {
      return "";
    }
  }

  async readItem() {
    const text = await this.readText();
    return text ? { contentType: "text", content: text, mimeType: "text/plain" } : null;
  }

  async writeText(text) {
    await clipboard.write(String(text || ""));
  }

  async writeItem(item) {
    if (item?.contentType === "text") {
      await this.writeText(item.content);
    }
  }
}
