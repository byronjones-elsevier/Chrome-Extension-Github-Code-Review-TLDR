import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

export interface RecordedRequest {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
}

export interface FakeProvider {
  port: number;
  requests: RecordedRequest[];
  /** Key the server accepts; any other key gets a 401. Undefined accepts everything. */
  acceptKey: string | undefined;
  /** Milliseconds to hold each reply, to imitate a slow local model. */
  delayMs: number;
  close: () => Promise<void>;
}

/** A local stand-in for an Anthropic or OpenAI-compatible endpoint. */
export async function startFakeProvider(): Promise<FakeProvider> {
  const requests: RecordedRequest[] = [];
  const state: { acceptKey: string | undefined; delayMs: number } = {
    acceptKey: undefined,
    delayMs: 0,
  };
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      requests.push({
        method: req.method ?? "",
        path: req.url ?? "",
        headers: req.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      });
      const answer = (): void => {
        const sent =
          req.headers["x-api-key"] ??
          req.headers["authorization"]?.toString().replace("Bearer ", "");
        if (state.acceptKey !== undefined && sent !== state.acceptKey) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: "invalid key" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        const text = Buffer.concat(chunks).toString("utf8");
        const ids = [...text.matchAll(/Section id: (\w+)/g)].map((m) => m[1] ?? "");
        // Only the ranking schema asks for a priority; Markdown files rate highest here, so the
        // order differs from the page order.
        const paths = new Map(
          [...text.matchAll(/Section id: (\w+)\\nPath: ([^\\\s"]+)/g)].map((m) => [
            m[1] ?? "",
            m[2] ?? "",
          ]),
        );
        const ranked = text.includes('"priority"');
        const synthIds = [...text.matchAll(/Id: (s\d+)/g)].map((m) => m[1] ?? "");
        if (synthIds.length > 0) {
          // The second pass: an overview, and ratings that put the last section first.
          const reply = {
            overview: "Overview of the pull request: a small change.",
            ...(text.includes('"sections"')
              ? {
                  sections: synthIds.map((id, index) => ({
                    sectionId: id,
                    priority: index === synthIds.length - 1 ? 5 : 1,
                    reason: `Reason for ${id}.`,
                  })),
                }
              : {}),
          };
          res.end(
            JSON.stringify(
              req.url === "/v1/messages"
                ? { content: [{ type: "tool_use", input: reply }] }
                : { choices: [{ message: { content: JSON.stringify(reply) } }] },
            ),
          );
        } else if (text.includes("Reply with a JSON object")) {
          const reply = { status: "ok" };
          res.end(
            JSON.stringify(
              req.url === "/v1/messages"
                ? { content: [{ type: "tool_use", input: reply }] }
                : { choices: [{ message: { content: JSON.stringify(reply) } }] },
            ),
          );
        } else if (req.url === "/v1/messages" && text.includes("tool_choice")) {
          res.end(
            JSON.stringify({
              content: [
                {
                  type: "tool_use",
                  input: {
                    explanations: ids.map((id) => ({
                      sectionId: id,
                      summary: `Changes \`${id.slice(0, 4)}\` behavior <b>safely</b>.`,
                      category: "logic",
                      ...(ranked
                        ? { priority: (paths.get(id) ?? "").endsWith(".md") ? 5 : 2 }
                        : {}),
                    })),
                  },
                },
              ],
            }),
          );
        } else if (req.url === "/v1/messages") {
          res.end(JSON.stringify({ content: [{ type: "text", text: "OK" }] }));
        } else {
          res.end(JSON.stringify({ choices: [{ message: { content: "OK" } }] }));
        }
      };
      if (state.delayMs > 0) setTimeout(answer, state.delayMs);
      else answer();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as AddressInfo).port,
    requests,
    get acceptKey() {
      return state.acceptKey;
    },
    set acceptKey(value) {
      state.acceptKey = value;
    },
    get delayMs() {
      return state.delayMs;
    },
    set delayMs(value) {
      state.delayMs = value;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
