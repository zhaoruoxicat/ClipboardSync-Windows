export function setLogLevel(_level) {}

export function createLogger(_scope = "app") {
  return {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {}
  };
}
