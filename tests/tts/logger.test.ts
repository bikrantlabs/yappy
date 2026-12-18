import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createAppLogger } from "../../lib/logger";

const temporaryDirectories: string[] = [];

function temporaryDirectory() {
  const directory = mkdtempSync(join(tmpdir(), "yappy-logger-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("local application logger", () => {
  it("writes structured logs into a private, rotated-log directory", async () => {
    const dataDirectory = temporaryDirectory();
    const logger = createAppLogger({ dataDirectory });

    logger.info({ event: "test-event", requestId: "local-test" }, "Test log entry");
    await new Promise<void>((resolve, reject) => {
      logger.flush((error) => error ? reject(error) : resolve());
    });

    const logPath = join(dataDirectory, "logs", readdirSync(join(dataDirectory, "logs")).find((file) => file.endsWith(".log"))!);
    const output = readFileSync(logPath, "utf8");
    expect(output).toContain('"event":"test-event"');
    expect(output).toContain("Test log entry");
    expect(statSync(join(dataDirectory, "logs")).mode & 0o777).toBe(0o700);
    expect(statSync(logPath).mode & 0o777).toBe(0o600);
    await new Promise<void>((resolve) => logger.flush(() => resolve()));
  });
});
