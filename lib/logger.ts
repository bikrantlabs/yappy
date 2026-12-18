import { chmodSync, lstatSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import pino from "pino";

export interface AppLoggerOptions {
  dataDirectory?: string;
  level?: string;
}

export function createAppLogger(options: AppLoggerOptions = {}): pino.Logger {
  const dataDirectory = resolve(/* turbopackIgnore: true */ options.dataDirectory ?? join(homedir(), ".yappy"));
  const logDirectory = join(dataDirectory, "logs");
  mkdirSync(dataDirectory, { recursive: true, mode: 0o700 });
  if (lstatSync(dataDirectory).isSymbolicLink()) {
    throw new Error("Yappy data directory cannot be a symbolic link.");
  }
  mkdirSync(logDirectory, { recursive: true, mode: 0o700 });
  if (lstatSync(logDirectory).isSymbolicLink()) {
    throw new Error("Yappy log directory cannot be a symbolic link.");
  }
  chmodSync(dataDirectory, 0o700);
  chmodSync(logDirectory, 0o700);

  const transport = pino.transport({
    target: "pino-roll",
    options: {
      file: join(logDirectory, "yappy.log"),
      size: "10m",
      frequency: "daily",
      limit: { count: 5 },
      mkdir: true,
      mode: 0o600,
    },
  });

  return pino({ level: options.level ?? process.env.YAPPY_LOG_LEVEL ?? "info" }, transport);
}

const globalForLogger = globalThis as typeof globalThis & { yappyLogger?: pino.Logger };

export function getAppLogger(): pino.Logger {
  globalForLogger.yappyLogger ??= createAppLogger();
  return globalForLogger.yappyLogger;
}
