import { invoke } from "@tauri-apps/api/core";

export type ClientLogLevel = "debug" | "info" | "warn" | "error";

export interface ClientLogFields {
  [key: string]: unknown;
}

const MAX_FIELD_COUNT = 32;
const MAX_STRING_LENGTH = 1000;

export function isClientLoggingAvailable(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "string") {
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
  }
  if (depth >= 2) {
    return undefined;
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map((item) => sanitizeValue(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, MAX_FIELD_COUNT)) {
      const sanitized = sanitizeValue(item, depth + 1);
      if (sanitized !== undefined) {
        result[key] = sanitized;
      }
    }
    return result;
  }
  return undefined;
}

export function sanitizeLogFields(fields: ClientLogFields): Record<string, unknown> {
  const sanitized = sanitizeValue(fields, 0);
  return sanitized && typeof sanitized === "object" && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : {};
}

export function logClientEvent(
  level: ClientLogLevel,
  event: string,
  fields: ClientLogFields = {},
  message?: string,
): void {
  if (!isClientLoggingAvailable()) return;
  void invoke("log_frontend", {
    level,
    event,
    message: message ?? null,
    fields: sanitizeLogFields(fields),
  }).catch(() => undefined);
}
