import { execFile } from "node:child_process";
import { join, resolve } from "node:path";

export const DEFAULT_TTS_TIMEOUT_MS = 10 * 60 * 1000;

export type PocketTtsRunner = (
  executable: string,
  args: string[],
  timeoutMs: number,
) => Promise<void>;

export class PocketTtsCommandError extends Error {
  constructor(
    message: string,
    public readonly stderr: string,
  ) {
    super(message);
    this.name = "PocketTtsCommandError";
  }
}

export function getPocketTtsPath(): string {
  const configuredPath = process.env.POCKET_TTS_BIN?.trim();
  return resolve(/* turbopackIgnore: true */ configuredPath || join(process.cwd(), "bin", "pocket-tts"));
}

export const runPocketTts: PocketTtsRunner = (executable, args, timeoutMs) =>
  new Promise((resolveCommand, rejectCommand) => {
    execFile(
      executable,
      args,
      { timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
      (error, _stdout, stderr) => {
        if (error) {
          rejectCommand(
            new PocketTtsCommandError(
              "The speech engine command failed.",
              typeof stderr === "string" ? stderr : "",
            ),
          );
          return;
        }

        resolveCommand();
      },
    );
  });
