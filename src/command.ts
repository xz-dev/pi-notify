import { spawn as nodeSpawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";
import { stripVTControlCharacters } from "node:util";

import type { ActionExecutionObserver, NotificationEnvironment } from "./types.js";

interface CapturedStreamLike {
  on(event: "data", listener: (chunk: Buffer | string) => void): unknown;
  unref?: () => void;
}

interface ChildProcessLike {
  stdout?: CapturedStreamLike | null;
  stderr?: CapturedStreamLike | null;
  once(event: string, listener: (...args: any[]) => void): unknown;
  unref(): void;
}

interface CommandSpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  shell: true;
  detached: true;
  stdio: "ignore" | ["ignore", "pipe", "pipe"];
  windowsHide: true;
}

interface ShellSpawnOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  shell: false;
  detached: true;
  stdio: "ignore" | ["ignore", "pipe", "pipe"];
  windowsHide: true;
}

interface CommandLauncherOptions {
  inheritedEnvironment?: NodeJS.ProcessEnv;
  spawn?: (command: string, options: CommandSpawnOptions) => ChildProcessLike;
  warn: (message: string) => void;
}

interface ShellLauncherOptions {
  inheritedEnvironment?: NodeJS.ProcessEnv;
  spawn?: (executable: string, args: readonly string[], options: ShellSpawnOptions) => ChildProcessLike;
  warn: (message: string) => void;
}

export class CommandLaunchError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CommandLaunchError";
  }
}

function clearNotificationEnvironment(environment: NodeJS.ProcessEnv): void {
  for (const key of Object.keys(environment)) {
    if (key.toUpperCase().startsWith("PI_NOTIFY_")) delete environment[key];
  }
}

function buildEnvironment(
  inheritedEnvironment: NodeJS.ProcessEnv,
  notificationEnvironment: NotificationEnvironment,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...inheritedEnvironment };
  clearNotificationEnvironment(env);
  for (const [key, value] of Object.entries(notificationEnvironment)) {
    if (value !== undefined) env[key] = value;
  }
  return env;
}

const MAX_CAPTURED_OUTPUT_BYTES = 4 * 1024;

function diagnosticText(bytes: Buffer, truncated: boolean): string {
  const decoder = new StringDecoder("utf8");
  const text = decoder.write(bytes) + (truncated ? "" : decoder.end());
  const output = stripVTControlCharacters(text)
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")
    .trimEnd();
  return truncated ? `${output}${output ? "\n" : ""}…[truncated]` : output;
}

export function boundedText(text: string): string {
  const bytes = Buffer.from(text.slice(0, MAX_CAPTURED_OUTPUT_BYTES + 1));
  return diagnosticText(bytes.subarray(0, MAX_CAPTURED_OUTPUT_BYTES), bytes.length > MAX_CAPTURED_OUTPUT_BYTES);
}

function captureOutput(stream: CapturedStreamLike | null | undefined): () => string {
  const chunks: Buffer<ArrayBufferLike>[] = [];
  let capturedBytes = 0;
  let truncated = false;
  stream?.on("data", (chunk) => {
    if (capturedBytes >= MAX_CAPTURED_OUTPUT_BYTES) {
      truncated = true;
      return;
    }
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const remaining = MAX_CAPTURED_OUTPUT_BYTES - capturedBytes;
    const captured = bytes.subarray(0, remaining);
    chunks.push(captured);
    capturedBytes += captured.length;
    if (captured.length < bytes.length) truncated = true;
  });
  stream?.unref?.();
  return () => diagnosticText(Buffer.concat(chunks), truncated);
}

class CommandExitError extends Error {
  constructor(
    noun: string,
    readonly code: number | null,
    readonly signal: string | null,
    readonly stdout: string,
    readonly stderr: string,
  ) {
    super(`Notification ${noun} exited with ${signal ? `signal ${signal}` : `code ${code ?? "unknown"}`}`);
  }
}

export function failureDetail(error: unknown): string {
  if (!(error instanceof CommandExitError)) return boundedText(error instanceof Error ? error.message : String(error));
  return [error.message, error.stderr && `stderr:\n${error.stderr}`, error.stdout && `stdout:\n${error.stdout}`]
    .filter(Boolean).join("\n");
}

function observeChild(child: ChildProcessLike, noun: string, observer: ActionExecutionObserver): void {
  const stdout = captureOutput(child.stdout);
  const stderr = captureOutput(child.stderr);
  child.once("error", (error) => observer.reportFailure(error));
  child.once("close", (code, signal) => {
    if (code === 0 && signal === null) return;
    observer.reportFailure(new CommandExitError(noun, code, signal, stdout(), stderr()));
  });
}

export function createCommandLauncher(options: CommandLauncherOptions) {
  const inheritedEnvironment = options.inheritedEnvironment ?? process.env;
  const spawn = options.spawn ?? ((command, spawnOptions) => nodeSpawn(command, spawnOptions));

  return (
    command: string,
    cwd: string,
    notificationEnvironment: NotificationEnvironment,
    observer?: ActionExecutionObserver,
  ): void => {
    const env = buildEnvironment(inheritedEnvironment, notificationEnvironment);

    try {
      const child = spawn(command, {
        cwd,
        env,
        shell: true,
        detached: true,
        stdio: observer ? ["ignore", "pipe", "pipe"] : "ignore",
        windowsHide: true,
      });
      if (observer) observeChild(child, "command", observer);
      else child.once("error", (error) => options.warn(`Cannot launch notification command: ${error.message}`));
      child.unref();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!observer) options.warn(`Cannot launch notification command: ${message}`);
      throw new CommandLaunchError(`Cannot launch notification command: ${message}`, { cause: error });
    }
  };
}

export function createShellLauncher(options: ShellLauncherOptions) {
  const inheritedEnvironment = options.inheritedEnvironment ?? process.env;
  const spawn =
    options.spawn ??
    ((executable, args, spawnOptions) =>
      nodeSpawn(executable, [...args], spawnOptions) as ChildProcessLike);

  return (
    executable: string,
    args: readonly string[],
    cwd: string,
    notificationEnvironment: NotificationEnvironment,
    observer?: ActionExecutionObserver,
  ): void => {
    const env = buildEnvironment(inheritedEnvironment, notificationEnvironment);

    try {
      const child = spawn(executable, args, {
        cwd,
        env,
        shell: false,
        detached: true,
        stdio: observer ? ["ignore", "pipe", "pipe"] : "ignore",
        windowsHide: true,
      });
      if (observer) observeChild(child, "shell", observer);
      else child.once("error", (error) => options.warn(`Cannot launch notification shell: ${error.message}`));
      child.unref();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!observer) options.warn(`Cannot launch notification shell: ${message}`);
      throw new CommandLaunchError(`Cannot launch notification shell: ${message}`, { cause: error });
    }
  };
}
