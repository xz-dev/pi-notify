import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import registerExtension, { type NotificationRuntime } from "../index.js";
import { createCommandLauncher, createShellLauncher } from "../src/command.js";
import { createOscLauncher } from "../src/osc.js";

interface Toast {
  message: string;
  type?: "info" | "warning" | "error";
}

async function fixture(config: unknown): Promise<{ agentDir: string; cwd: string }> {
  const root = await mkdtemp(join(tmpdir(), "pi-notify-tui-errors-"));
  const agentDir = join(root, "agent");
  const cwd = join(root, "project");
  await mkdir(join(cwd, ".pi"), { recursive: true });
  await mkdir(agentDir, { recursive: true });
  await writeFile(join(agentDir, "pi-notify.json"), JSON.stringify(config));
  return { agentDir, cwd };
}

function createHarness() {
  const handlers = new Map<string, (event: any, ctx: any) => void | Promise<void>>();
  const bus = new Map<string, Set<(data: unknown) => void>>();
  const tools: any[] = [];
  const commands = new Map<string, (args: string, ctx: any) => Promise<void>>();
  let historyWrites = 0;
  const pi = {
    on: (event: string, handler: (event: any, ctx: any) => void | Promise<void>) => handlers.set(event, handler),
    registerCommand: (name: string, command: any) => commands.set(name, command.handler),
    registerTool: (tool: any) => tools.push(tool),
    appendEntry: () => {
      historyWrites += 1;
    },
    sendMessage: () => {
      historyWrites += 1;
    },
    events: {
      on: (channel: string, handler: (data: unknown) => void) => {
        let listeners = bus.get(channel);
        if (!listeners) {
          listeners = new Set();
          bus.set(channel, listeners);
        }
        listeners.add(handler);
        return () => listeners!.delete(handler);
      },
      emit: (channel: string, data: unknown) => {
        for (const handler of bus.get(channel) ?? []) handler(data);
      },
    },
  };
  function open(ctx: ReturnType<typeof makeCtx>, rows = 200) {
    let view!: { render(width: number): string[]; handleInput(data: string): void };
    let closed = false;
    const custom = (factory: Function) => new Promise<void>((resolve) => {
      const keys = { matches: (data: string, key: string) => key === `tui.select.${data}` };
      view = factory({ terminal: { rows }, requestRender() {} }, {}, keys, () => { closed = true; resolve(); });
    });
    const result = commands.get("notify-errors")!("", { ...ctx, ui: { ...ctx.ui, custom } });
    return {
      text: () => view.render(140).join("\n"),
      key: (data: string) => view.handleInput(data),
      close: () => { view.handleInput("cancel"); assert.ok(closed); return result; },
    };
  }
  return { handlers, tools, open, pi: pi as any, historyWrites: () => historyWrites };
}

function makeCtx(cwd: string, toasts: Toast[], mode = "rpc") {
  const statuses: (string | undefined)[] = [];
  return {
    cwd, mode, statuses,
    hasUI: mode === "rpc" || mode === "tui",
    ui: {
      setStatus: (_key: string, text?: string) => { statuses.push(text); },
      notify: (message: string, type?: Toast["type"]) => toasts.push({ message, type }),
    },
    isProjectTrusted: () => true,
    sessionManager: {
      getSessionId: () => "session-1",
      getSessionFile: () => "/sessions/one.jsonl",
    },
  };
}

interface FakeChild extends EventEmitter {
  stdout: EventEmitter & { unref: () => void; unrefCalls: number };
  stderr: EventEmitter & { unref: () => void; unrefCalls: number };
  unref(): void;
}

function fakeStream(): FakeChild["stdout"] {
  const stream = new EventEmitter() as FakeChild["stdout"];
  stream.unrefCalls = 0;
  stream.unref = () => {
    stream.unrefCalls += 1;
  };
  return stream;
}

function fakeChild(unrefError?: Error): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdout = fakeStream();
  child.stderr = fakeStream();
  child.unref = () => {
    if (unrefError) throw unrefError;
  };
  return child;
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 5));
}

test("trusted hook identifies the fourth entry even after filtering and reversed completion", async () => {
  const { agentDir, cwd } = await fixture({ hooks: { "user-ready": { actions: ["cmd:global"] } } });
  const path = join(cwd, ".pi", "pi-notify.json");
  await writeFile(path, JSON.stringify({
    hooks: { "user-ready": { actions: ["cmd:private", "invalid", "bel", "cmd:private"] } },
  }));
  const { handlers, pi } = createHarness();
  const warnings: string[] = [];
  const children: FakeChild[] = [];
  const warn = (message: string) => warnings.push(message);
  registerExtension(pi, {
    agentDir, warn, launchBel() {}, launchOsc() {}, launchShell() {},
    launchCommand: createCommandLauncher({ warn, spawn: () => {
      const child = fakeChild();
      children.push(child);
      return child;
    } }),
  });
  const toasts: Toast[] = [];
  const ctx = makeCtx(cwd, toasts, "print");
  await handlers.get("session_start")!({}, ctx);
  pi.events.emit("pi:semantic-hook:v1", { version: 1, name: "user-ready" });
  await flush();
  assert.equal(children.length, 2);
  warnings.length = 0; // Ignore configuration validation warnings.
  children[1]!.stderr.emit("data", "Error: Unknown option: --preload\nWarning: package");
  children[1]!.emit("close", 1, null);
  children[0]!.emit("close", 0, null);
  assert.equal(warnings.length, 1);
  assert.deepEqual(toasts, []);
  assert.deepEqual(ctx.statuses, []);
  assert.match(warnings[0]!, /hook:user-ready.*cmd #4/);
  assert.ok(warnings[0]!.includes(path));
  assert.doesNotMatch(warnings[0]!, /private|stdout:|PI_NOTIFY_/);
  assert.match(warnings[0]!, /code 1\nstderr:\nError: Unknown option: --preload\nWarning: package/);
  assert.ok(warnings[0]!.indexOf(path) < warnings[0]!.indexOf("stderr:"));
});

test("delayed global failures keep the configured position when the project is untrusted", async () => {
  const { agentDir, cwd } = await fixture({ events: { agent_settled: { delayMs: 1, actions: ["bel", "js:private"] } } });
  await writeFile(join(cwd, ".pi", "pi-notify.json"), JSON.stringify({ events: { agent_settled: { actions: [] } } }));
  const { handlers, pi } = createHarness();
  const warnings: string[] = [];
  let fire!: () => void;
  registerExtension(pi, {
    agentDir, launchBel() {}, launchOsc() {}, launchCommand() {}, launchShell() {},
    scheduler: { setTimeout(fn) { fire = fn; return {}; }, clearTimeout() {} },
    runJs: async () => { throw new Error(`\x1b[31mfailed\x1b[0m${"文".repeat(3000)}END`); },
    warn: (message) => warnings.push(message),
  });
  const toasts: Toast[] = [];
  const ctx = { ...makeCtx(cwd, toasts, "json"), isProjectTrusted: () => false };
  await handlers.get("agent_settled")!({}, ctx);
  assert.equal(warnings.length, 0);
  fire();
  await flush();
  assert.equal(warnings.length, 1);
  assert.deepEqual(toasts, []);
  assert.deepEqual(ctx.statuses, []);
  assert.match(warnings[0]!, /event:agent_settled.*js #2/);
  assert.match(warnings[0]!, /failed文+\n…\[truncated\]/);
  assert.doesNotMatch(warnings[0]!, /\x1b|\[31m|�|END|private/);
  assert.ok(warnings[0]!.includes(join(agentDir, "pi-notify.json")));
});

test("event and hook action failures show TUI-only errors and later actions continue", async () => {
  const { agentDir, cwd } = await fixture({
    events: {
      agent_settled: { actions: ["bel", "osc:Pi|Ready", "js:boom", "cmd:after-event"] },
    },
    hooks: {
      "agent-notify": { actions: [["shell:/missing/tool", "x"], "cmd:after-hook"] },
    },
  });
  const { handlers, tools, pi, historyWrites } = createHarness();
  const toasts: Toast[] = [];
  const commands: string[] = [];
  const warnings: string[] = [];
  const runtime: NotificationRuntime = {
    agentDir,
    launchBel: () => {
      throw new Error("bel failed");
    },
    launchOsc: () => {
      throw new Error("osc failed");
    },
    launchCommand: (command) => commands.push(command),
    launchShell: () => {
      throw new Error("shell failed");
    },
    runJs: async () => {
      throw new Error("js failed");
    },
    warn: (message) => warnings.push(message),
  };
  const ctx = makeCtx(cwd, toasts, "tui");

  registerExtension(pi, runtime);
  await handlers.get("session_start")?.({ type: "session_start" }, ctx);
  await handlers.get("agent_settled")?.({ type: "agent_settled" }, ctx);
  const result = await tools[0]!.execute("call-1", { title: "T", content: "C" }, undefined, undefined, ctx);
  await flush();

  assert.equal(result.content[0].text, "Notification hook published");
  assert.deepEqual(commands, ["after-event", "after-hook"]);
  assert.deepEqual(toasts, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(ctx.statuses, ["pi-notify: 1 error", "pi-notify: 2 errors", "pi-notify: 3 errors", "pi-notify: 4 errors"]);
  assert.equal(historyWrites(), 0);
});

test("notify-errors snapshots the latest 20 and acknowledges only the displayed failures", async () => {
  const { agentDir, cwd } = await fixture({ events: { agent_settled: { actions: ["cmd:hidden"] } } });
  const { handlers, pi, open, historyWrites } = createHarness();
  const ctx = makeCtx(cwd, [], "tui");
  const children: FakeChild[] = [];
  const warnings: string[] = [];
  const warn = (message: string) => warnings.push(message);
  registerExtension(pi, {
    agentDir, warn, launchOsc() {}, launchShell() {},
    launchCommand: createCommandLauncher({ warn, spawn() {
      const child = fakeChild();
      children.push(child);
      return child;
    } }),
  });
  await handlers.get("session_start")!({}, ctx);
  const empty = open(ctx);
  assert.match(empty.text(), /No notification errors/);
  await empty.close();
  for (let n = 1; n <= 22; n++) {
    await handlers.get("agent_settled")!({}, ctx);
    children[n - 1]!.stderr.emit("data", `failure-${n}!`);
    if (n <= 21) children[n - 1]!.emit("close", 1, null);
  }
  assert.equal(ctx.statuses.at(-1), "pi-notify: 20 errors");
  const first = open(ctx);
  const text = first.text();
  assert.equal(ctx.statuses.at(-1), undefined);
  assert.equal(text.match(/failure-/g)?.length, 20);
  assert.match(text, /failure-21![\s\S]*failure-2!/);
  assert.match(text, /event:agent_settled.*cmd #1.*code 1/);
  assert.doesNotMatch(text, /failure-1!|hidden/);
  await first.close();
  const next = open(ctx, 10);
  assert.match(next.text(), /failure-21!/);
  next.key("pageDown");
  assert.doesNotMatch(next.text(), /failure-21!/);
  next.key("pageUp");
  children[21]!.emit("close", 1, null);
  assert.doesNotMatch(next.text(), /failure-22!/);
  await next.close();
  assert.equal(ctx.statuses.at(-1), "pi-notify: 1 error");
  const latest = open(ctx);
  assert.match(latest.text(), /failure-22![\s\S]*failure-21!/);
  await latest.close();
  assert.deepEqual(warnings, []);
  assert.equal(historyWrites(), 0);
});

test("shutdown discards history and isolates old child callbacks and views", async () => {
  const { agentDir, cwd } = await fixture({ events: { agent_settled: { actions: ["cmd:one", "cmd:two"] } } });
  const { handlers, pi, open } = createHarness();
  const old = makeCtx(cwd, [], "tui");
  const fresh = makeCtx(cwd, [], "tui");
  const children: FakeChild[] = [];
  const warnings: string[] = [];
  const warn = (message: string) => warnings.push(message);
  registerExtension(pi, {
    agentDir, warn, launchOsc() {}, launchShell() {},
    launchCommand: createCommandLauncher({ warn, spawn() {
      const child = fakeChild();
      children.push(child);
      return child;
    } }),
  });
  await handlers.get("session_start")!({}, old);
  await handlers.get("agent_settled")!({}, old);
  children[0]!.emit("close", 7, null);
  const pending = open(old);
  assert.equal(old.statuses.at(-1), "pi-notify: 1 error");
  await handlers.get("session_shutdown")!({}, old);
  assert.equal(old.statuses.at(-1), undefined);
  await handlers.get("session_start")!({}, fresh);
  const empty = open(fresh);
  assert.match(empty.text(), /No notification errors/);
  await empty.close();
  await handlers.get("agent_settled")!({}, fresh);
  children[2]!.emit("close", 8, null);
  children[1]!.emit("close", 9, null);
  assert.doesNotMatch(pending.text(), /code [789]/);
  await pending.close();
  assert.equal(fresh.statuses.at(-1), "pi-notify: 1 error");
  const latest = open(fresh);
  assert.match(latest.text(), /code 8/);
  assert.doesNotMatch(latest.text(), /code [79]/);
  await latest.close();
  assert.deepEqual(warnings, []);
});

test("RPC receives short action identifiers, stderr gets details, and shutdown stops both", async () => {
  const { agentDir, cwd } = await fixture({
    events: { agent_settled: { actions: ["cmd:failing-command"] } },
    hooks: {
      "agent-notify": {
        actions: [
          ["shell:/failing/tool", "x"],
          ["shell:/signaled/tool", "y"],
        ],
      },
    },
  });
  const { handlers, tools, pi } = createHarness();
  const toasts: Toast[] = [];
  const warnings: string[] = [];
  const commandChildren: FakeChild[] = [];
  const shellChildren: FakeChild[] = [];
  const ctx = makeCtx(cwd, toasts);

  registerExtension(pi, {
    agentDir,
    launchOsc: () => undefined,
    launchCommand: createCommandLauncher({
      spawn: () => {
        const child = fakeChild();
        commandChildren.push(child);
        return child;
      },
      warn: (message) => warnings.push(message),
    }),
    launchShell: createShellLauncher({
      spawn: () => {
        const child = fakeChild();
        shellChildren.push(child);
        return child;
      },
      warn: (message) => warnings.push(message),
    }),
    warn: (message) => warnings.push(message),
  });
  await handlers.get("session_start")?.({ type: "session_start" }, ctx);
  await handlers.get("agent_settled")?.({ type: "agent_settled" }, ctx);
  const published = await tools[0]!.execute("call-2", { title: "T", content: "C" }, undefined, undefined, ctx);
  assert.equal(published.content[0].text, "Notification hook published");
  await flush();

  assert.equal(commandChildren[0]!.stdout.unrefCalls, 1);
  assert.equal(commandChildren[0]!.stderr.unrefCalls, 1);
  commandChildren[0]!.stdout.emit("data", Buffer.from("partial result\n"));
  commandChildren[0]!.stderr.emit("data", Buffer.from("service timeout\n"));
  commandChildren[0]!.emit("close", 7, null);
  commandChildren[0]!.emit("error", new Error("late duplicate"));
  shellChildren[0]!.emit("error", new Error("spawn EACCES"));
  shellChildren[0]!.emit("close", 1, null);
  shellChildren[1]!.emit("close", null, "SIGTERM");
  shellChildren[1]!.emit("error", new Error("late signal duplicate"));
  assert.deepEqual(ctx.statuses, []);
  assert.equal(toasts.length, 3);
  assert.match(toasts[0]!.message, /event:agent_settled.*cmd #1/);
  assert.match(toasts[1]!.message, /hook:agent-notify.*shell #1/);
  assert.match(toasts[2]!.message, /hook:agent-notify.*shell #2/);
  for (const toast of toasts) {
    assert.equal(toast.type, "error");
    assert.doesNotMatch(toast.message, /partial result|service timeout|EACCES|\n|Source:/);
  }
  assert.equal(warnings.length, 3);
  assert.match(warnings[0]!, /event:agent_settled.*cmd #1.*code 7/);
  assert.match(warnings[0]!, /stdout:\npartial result/);
  assert.match(warnings[0]!, /stderr:\nservice timeout/);
  assert.match(warnings[1]!, /hook:agent-notify.*shell #1.*spawn EACCES/);
  assert.match(warnings[2]!, /hook:agent-notify.*shell #2.*signal SIGTERM/);
  assert.doesNotMatch(warnings[2]!, /stdout:|stderr:/);
  assert.ok(warnings[0]!.indexOf("stderr:") < warnings[0]!.indexOf("stdout:"));

  await handlers.get("agent_settled")?.({ type: "agent_settled" }, ctx);
  await flush();
  const warningCount = warnings.length;
  await handlers.get("session_shutdown")?.({ type: "session_shutdown" }, ctx);
  commandChildren[1]!.emit("close", 9, null);
  assert.equal(toasts.length, 3);
  assert.equal(warnings.length, warningCount);
});

test("failed process output is bounded and successful output stays silent", async () => {
  const { agentDir, cwd } = await fixture({
    events: { agent_settled: { actions: ["cmd:large-failure", "cmd:success"] } },
  });
  const { handlers, pi } = createHarness();
  const toasts: Toast[] = [];
  const warnings: string[] = [];
  const children: FakeChild[] = [];
  const ctx = makeCtx(cwd, toasts);

  registerExtension(pi, {
    agentDir,
    launchOsc: () => undefined,
    launchCommand: createCommandLauncher({
      spawn: () => {
        const child = fakeChild();
        children.push(child);
        return child;
      },
      warn: (message) => warnings.push(message),
    }),
    launchShell: () => undefined,
    warn: (message) => warnings.push(message),
  });
  await handlers.get("session_start")?.({ type: "session_start" }, ctx);
  await handlers.get("agent_settled")?.({ type: "agent_settled" }, ctx);
  await flush();

  children[0]!.stdout.emit("data", Buffer.from(`BEGIN-${"x".repeat(4089)}文-END`));
  children[0]!.stderr.emit("data", Buffer.from(`stderr\u001b]8;;https://example.invalid\u0007 detail${"z".repeat(5000)}`));
  children[0]!.emit("close", 2, null);
  children[1]!.stdout.emit("data", Buffer.from("successful output"));
  children[1]!.emit("close", 0, null);

  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /Notification command exited with code 2/);
  assert.match(warnings[0]!, /stdout:\nBEGIN-/);
  assert.equal(warnings[0]!.match(/…\[truncated\]/g)?.length, 2);
  assert.doesNotMatch(warnings[0]!, /-END|�|example\.invalid/);
  assert.match(warnings[0]!, /stderr:\nstderr detail/);
  assert.doesNotMatch(warnings[0]!, /\u001b|\u0007/);
});

test("sync spawn and unref failures report exactly once to stderr and RPC", async () => {
  const { agentDir, cwd } = await fixture({
    events: { agent_settled: { actions: ["cmd:spawn-fails", "cmd:unref-fails"] } },
  });
  const { handlers, pi } = createHarness();
  const toasts: Toast[] = [];
  const warnings: string[] = [];
  const children: EventEmitter[] = [];
  let launch = 0;
  const ctx = makeCtx(cwd, toasts);

  registerExtension(pi, {
    agentDir,
    launchOsc: () => undefined,
    launchCommand: createCommandLauncher({
      spawn: () => {
        launch += 1;
        if (launch === 1) throw new Error("spawn sync failed");
        const child = fakeChild(new Error("unref failed"));
        children.push(child);
        return child;
      },
      warn: (message) => warnings.push(message),
    }),
    launchShell: () => undefined,
    warn: (message) => warnings.push(message),
  });
  await handlers.get("session_start")?.({ type: "session_start" }, ctx);
  await handlers.get("agent_settled")?.({ type: "agent_settled" }, ctx);
  await flush();
  children[0]!.emit("error", new Error("late child error"));
  children[0]!.emit("exit", 8, null);

  assert.equal(toasts.length, 2);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0]!, /cmd #1.*Cannot launch notification command: spawn sync failed/);
  assert.match(warnings[1]!, /cmd #2.*Cannot launch notification command: unref failed/);
});

test("a throwing footer never blocks later actions or falls back to chat or stderr", async () => {
  const { agentDir, cwd } = await fixture({
    events: { agent_settled: { actions: ["js:boom", "cmd:after"] } },
  });
  const { handlers, pi, historyWrites } = createHarness();
  const commands: string[] = [];
  const warnings: string[] = [];
  const toasts: Toast[] = [];
  const ctx = makeCtx(cwd, toasts, "tui");
  ctx.ui.setStatus = () => { throw new Error("UI unavailable"); };

  registerExtension(pi, {
    agentDir,
    launchOsc: () => undefined,
    launchCommand: (command) => commands.push(command),
    launchShell: () => undefined,
    runJs: async () => {
      throw new Error("js failed");
    },
    warn: (message) => warnings.push(message),
  });
  await handlers.get("session_start")?.({ type: "session_start" }, ctx);
  await handlers.get("agent_settled")?.({ type: "agent_settled" }, ctx);
  await flush();

  assert.deepEqual(commands, ["after"]);
  assert.deepEqual(warnings, []);
  assert.deepEqual(toasts, []);
  assert.equal(historyWrites(), 0);
});

test("an asynchronous Windows fallback failure is reported once without an uncaught callback error", () => {
  const warnings: string[] = [];
  const failures: string[] = [];
  const child = fakeChild();
  const launch = createOscLauncher({
    environment: { WT_SESSION: "1" },
    write: () => {
      throw new Error("fallback write failed");
    },
    resolvePowerShell: () => "powershell.exe",
    spawn: () => child,
    warn: (message) => warnings.push(message),
  });

  launch("Pi", "Ready", {
    isCurrent: () => true,
    reportFailure: (error) => failures.push(error instanceof Error ? error.message : String(error)),
  });
  assert.doesNotThrow(() => child.emit("error", new Error("PowerShell failed")));
  child.emit("exit", 1, null);

  assert.deepEqual(failures, ["fallback write failed"]);
  assert.ok(warnings.some((message) => message.includes("PowerShell failed")));
});

test("notification.osc reports an asynchronous fallback failure through its js action", async () => {
  const { agentDir, cwd } = await fixture({
    events: { agent_settled: { actions: ["js:notification.osc('Pi', 'Ready')", "cmd:after"] } },
  });
  const { handlers, pi } = createHarness();
  const toasts: Toast[] = [];
  const warnings: string[] = [];
  const commands: string[] = [];
  const child = fakeChild();
  const ctx = makeCtx(cwd, toasts);

  registerExtension(pi, {
    agentDir,
    launchOsc: createOscLauncher({
      environment: { WT_SESSION: "1" },
      write: () => {
        throw new Error("fallback write failed");
      },
      resolvePowerShell: () => "powershell.exe",
      spawn: () => child,
      warn: (message) => warnings.push(message),
    }),
    launchCommand: (command) => commands.push(command),
    launchShell: () => undefined,
    warn: (message) => warnings.push(message),
  });
  await handlers.get("session_start")?.({ type: "session_start" }, ctx);
  await handlers.get("agent_settled")?.({ type: "agent_settled" }, ctx);
  await flush();
  assert.deepEqual(commands, ["after"]);

  assert.doesNotThrow(() => child.emit("error", new Error("PowerShell failed")));
  assert.match(warnings.find((message) => message.includes("fallback write failed"))!, /event:agent_settled.*js #1/);
  assert.equal(warnings.filter((message) => message.includes("fallback write failed")).length, 1);
});
