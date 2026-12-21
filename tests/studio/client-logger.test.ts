import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));

import { logClientEvent, sanitizeLogFields } from "../../app/components/studio/client-logger";

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue(undefined);
  vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("frontend client logger", () => {
  it("forwards structured events to the backend log file", () => {
    logClientEvent(
      "warn",
      "recording_too_short",
      { durationMs: 4_500, minimumSeconds: 10, samples: Number.NaN, nested: { value: 1 }, callback: () => undefined },
      "Recording was too short.",
    );
    expect(invokeMock).toHaveBeenCalledWith("log_frontend", {
      level: "warn",
      event: "recording_too_short",
      message: "Recording was too short.",
      fields: {
        durationMs: 4_500,
        minimumSeconds: 10,
        samples: "NaN",
        nested: { value: 1 },
      },
    });
  });

  it("truncates long strings and ignores empty fields", () => {
    const sanitized = sanitizeLogFields({ long: "a".repeat(1_500), none: null });
    expect(sanitized.long).toHaveLength(1_001);
    expect(sanitized.none).toBeNull();
  });

  it("does nothing outside the Tauri webview", () => {
    vi.stubGlobal("window", {});
    logClientEvent("info", "ignored");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("swallows logging failures so user operations are unaffected", async () => {
    invokeMock.mockRejectedValueOnce(new Error("logger unavailable"));
    expect(() => logClientEvent("error", "failed_event")).not.toThrow();
    await Promise.resolve();
  });
});
