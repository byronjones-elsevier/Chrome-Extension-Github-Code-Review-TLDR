import { describe, expect, it } from "vitest";
import { createPresence, type PresencePort } from "../../src/background/presence";
import { watchSite, type WatchPort } from "../../src/content/site-watch";

function port(url: string, id = "ext", name = "site") {
  const sent: unknown[] = [];
  const dropped: (() => void)[] = [];
  const fake: PresencePort & { sent: unknown[]; closed: boolean; drop: () => void } = {
    name,
    sender: { id, url },
    sent,
    closed: false,
    drop: () => dropped.forEach((listener) => listener()),
    postMessage: (message) => void sent.push(message),
    disconnect() {
      fake.closed = true;
    },
    onDisconnect: { addListener: (listener) => void dropped.push(listener) },
  };
  return fake;
}

const GITLAB = "https://gitlab.com/g/p/-/merge_requests/1";
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe("createPresence (D-20)", () => {
  it("tells a page on an allowed site it is allowed, and a revoked one to leave", async () => {
    let allowed = true;
    const presence = createPresence({
      extensionId: "ext",
      hasPermission: () => Promise.resolve(allowed),
    });
    const page = port(GITLAB);
    presence.attach(page);
    await flush();
    expect(page.sent).toEqual([{ type: "allowed" }]);
    allowed = false;
    await presence.recheck();
    expect(page.sent).toEqual([{ type: "allowed" }, { type: "revoked" }]);
    expect(page.closed).toBe(true);
    // A page that has been told is not told again.
    await presence.recheck();
    expect(page.sent).toHaveLength(2);
  });

  it("tells a page that connects after the revocation at once", async () => {
    const presence = createPresence({
      extensionId: "ext",
      hasPermission: () => Promise.resolve(false),
    });
    const page = port(GITLAB);
    presence.attach(page);
    await flush();
    expect(page.sent).toEqual([{ type: "revoked" }]);
  });

  it("ignores other ports, other extensions, and unsupported pages", async () => {
    const presence = createPresence({
      extensionId: "ext",
      hasPermission: () => Promise.resolve(false),
    });
    const others = [
      port(GITLAB, "ext", "llm"),
      port(GITLAB, "other"),
      port("https://evil.example/x"),
    ];
    others.forEach((p) => presence.attach(p));
    await flush();
    expect(others.flatMap((p) => p.sent)).toEqual([]);
  });

  it("forgets a page that disconnected", async () => {
    let allowed = true;
    const presence = createPresence({
      extensionId: "ext",
      hasPermission: () => Promise.resolve(allowed),
    });
    const page = port(GITLAB);
    presence.attach(page);
    await flush();
    page.drop();
    allowed = false;
    await presence.recheck();
    expect(page.sent).toEqual([{ type: "allowed" }]);
  });
});

function watchPort() {
  const messages: ((message: unknown) => void)[] = [];
  const drops: (() => void)[] = [];
  const fake: WatchPort & { say: (m: unknown) => void; drop: () => void; closed: boolean } = {
    closed: false,
    say: (message) => messages.forEach((listener) => listener(message)),
    drop: () => drops.forEach((listener) => listener()),
    onMessage: { addListener: (listener) => void messages.push(listener) },
    onDisconnect: { addListener: (listener) => void drops.push(listener) },
    disconnect() {
      fake.closed = true;
    },
  };
  return fake;
}

describe("watchSite", () => {
  it("removes the page integration when the worker says revoked, once", () => {
    const line = watchPort();
    let removed = 0;
    watchSite(
      () => (removed += 1),
      () => line,
    );
    line.say({ type: "allowed" });
    expect(removed).toBe(0);
    line.say({ type: "revoked" });
    line.say({ type: "revoked" });
    expect(removed).toBe(1);
  });

  it("opens the line again after it drops, a limited number of times", () => {
    const lines: ReturnType<typeof watchPort>[] = [];
    const tasks: (() => void)[] = [];
    watchSite(
      () => {},
      () => {
        const line = watchPort();
        lines.push(line);
        return line;
      },
      (task) => void tasks.push(task),
    );
    for (let i = 0; i < 10; i += 1) {
      lines.at(-1)?.drop();
      tasks.splice(0).forEach((task) => task());
    }
    // One first connection and five retries, then it gives up.
    expect(lines).toHaveLength(6);
  });

  it("learns of a revocation that happened while the worker was restarting", () => {
    const lines: ReturnType<typeof watchPort>[] = [];
    const tasks: (() => void)[] = [];
    let removed = 0;
    watchSite(
      () => (removed += 1),
      () => {
        const line = watchPort();
        lines.push(line);
        return line;
      },
      (task) => void tasks.push(task),
    );
    lines[0]?.drop();
    tasks.splice(0).forEach((task) => task());
    lines[1]?.say({ type: "revoked" });
    expect(removed).toBe(1);
  });

  it("stops watching when asked", () => {
    const line = watchPort();
    const stop = watchSite(
      () => {},
      () => line,
    );
    stop();
    expect(line.closed).toBe(true);
  });
});
