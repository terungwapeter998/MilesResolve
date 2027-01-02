// P30: one request must never end the process. Sent over a raw socket, because fetch would refuse these addresses itself.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { connect } from "node:net";
import { test } from "node:test";
import { instrument } from "../shared/telemetry.ts";

const quiet = { metrics: { log() {} }, log() {} };
const first = (port: number, line: string) => new Promise<string>((done, fail) => {
  const socket = connect(port, "127.0.0.1", () => socket.write(`${line} HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n`));
  let seen = "";
  socket.on("data", (part) => { seen += part; });
  socket.on("error", fail);
  socket.on("close", () => done(seen.split("\r\n")[0]!));
});

test("an unreadable address is answered 400 and a failing handler 500, and the server stays up", async () => {
  const server = createServer(instrument("test", async (req, res) => {
    new URL(req.url!, "http://local");
    if (req.url === "/boom") throw new Error("boom");
    res.end("ok");
  }, quiet));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  try {
    assert.match(await first(port, "GET //["), / 400 /);
    assert.match(await first(port, "GET //x:99999"), / 400 /);
    assert.match(await first(port, "GET /boom"), / 500 /);
    assert.match(await first(port, "GET /fine"), / 200 /);
  } finally {
    server.close();
  }
});
