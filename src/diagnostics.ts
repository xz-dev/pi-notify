import { truncateToVisualLines, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { boundedText, failureDetail } from "./command.js";

const LIMIT = 20;

export class NotificationDiagnostics {
  private readonly entries: string[] = [];
  private unread = 0;

  constructor(private readonly warn: (message: string) => void) {}

  private updateFooter(ctx: ExtensionContext): void {
    const count = this.unread;
    try {
      ctx.ui.setStatus("pi-notify", count ? `pi-notify: ${count} error${count === 1 ? "" : "s"}` : undefined);
    } catch {
      // An unavailable footer must not send the diagnostic back into chat or stderr.
    }
  }

  clear(ctx: ExtensionContext): void {
    this.entries.length = 0;
    this.unread = 0;
    if (ctx.mode === "tui") this.updateFooter(ctx);
  }

  async show(ctx: ExtensionContext, isCurrent: () => boolean): Promise<void> {
    if (ctx.mode !== "tui" || !isCurrent()) return;
    await ctx.ui.custom<void>((tui, _theme, keys, done) => {
      let snapshot: string | undefined;
      let offset = 0;
      let cachedWidth = 0;
      let lines: readonly string[] = [];
      const pageSize = () => Math.max(1, tui.terminal.rows - 5);
      return {
        invalidate() { cachedWidth = 0; },
        render: (width) => {
          if (!isCurrent()) return [];
          if (width !== cachedWidth) {
            const text = snapshot ?? (this.entries.join("\n\n") || "No notification errors.");
            lines = truncateToVisualLines(text, Infinity, width).visualLines;
            cachedWidth = width;
            if (snapshot === undefined) {
              snapshot = text;
              this.unread = 0;
              this.updateFooter(ctx);
            }
          }
          const size = pageSize();
          offset = Math.max(0, Math.min(offset, lines.length - size));
          const title = `pi-notify | ${offset + 1}/${lines.length} | Up/Down PgUp/PgDn scroll | Esc close`;
          return [title.slice(0, width), ...lines.slice(offset, offset + size)];
        },
        handleInput(data) {
          if (keys.matches(data, "tui.select.cancel")) return done();
          if (keys.matches(data, "tui.select.up")) offset--;
          else if (keys.matches(data, "tui.select.down")) offset++;
          else if (keys.matches(data, "tui.select.pageUp")) offset -= pageSize();
          else if (keys.matches(data, "tui.select.pageDown")) offset += pageSize();
          else return;
          tui.requestRender();
        },
      };
    }, { overlay: true, overlayOptions: { width: "90%" } });
  }

  report(ctx: ExtensionContext, key: string, file: string, action: string, error: unknown): void {
    const binding = key.startsWith("hook:") ? key : `event:${key}`;
    const summary = `pi-notify · ${binding} · ${action} action failed`;
    const detail = `Source: ${boundedText(file)}\n${summary}: ${failureDetail(error)}`;
    if (ctx.mode === "tui") {
      this.entries.unshift(`[${new Date().toISOString()}] ${detail}`);
      if (this.entries.length > LIMIT) this.entries.pop();
      this.unread = Math.min(LIMIT, this.unread + 1);
      this.updateFooter(ctx);
      return;
    }
    this.warn(detail);
    if (ctx.mode === "rpc") {
      try {
        ctx.ui.notify(summary, "error");
      } catch {
        // The diagnostic is already available on stderr.
      }
    }
  }
}
