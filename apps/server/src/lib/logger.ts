type Level = "debug" | "info" | "warn" | "error";
const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = order[(process.env.LOG_LEVEL as Level) ?? "info"] ?? order.info;
// Read directly (not via config/env) so logging works before configuration is validated.
const json = process.env.LOG_FORMAT === "json";

function errorFields(err: Error) {
  return { error: err.message, ...(process.env.NODE_ENV === "production" ? {} : { stack: err.stack }) };
}

function log(level: Level, message: string, extra?: unknown, fields?: Record<string, unknown>) {
  if (order[level] < threshold) return;
  const out = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  const ts = new Date().toISOString();
  if (json) {
    const payload: Record<string, unknown> = { ts, level, msg: message, ...fields };
    if (extra instanceof Error) Object.assign(payload, errorFields(extra));
    else if (extra !== undefined) payload.detail = extra;
    out(JSON.stringify(payload));
    return;
  }
  const suffix = fields && Object.keys(fields).length ? ` ${JSON.stringify(fields)}` : "";
  const line = `${ts} ${level.toUpperCase().padEnd(5)} ${message}${suffix}`;
  if (extra === undefined) out(line);
  else if (extra instanceof Error) out(line, process.env.NODE_ENV === "production" ? `— ${extra.message}` : `— ${extra.stack ?? extra.message}`);
  else out(line, extra);
}

export const logger = {
  debug: (m: string, e?: unknown) => log("debug", m, e),
  info: (m: string, e?: unknown) => log("info", m, e),
  warn: (m: string, e?: unknown) => log("warn", m, e),
  error: (m: string, e?: unknown) => log("error", m, e),
  /**
   * Structured operational event (`event` field is stable, for log-based alerts). In JSON mode the fields
   * are top-level keys; in text mode they are appended as JSON.
   */
  event: (level: Level, event: string, message: string, fields: Record<string, unknown> = {}, err?: unknown) =>
    log(level, message, err, { event, ...fields }),
};
