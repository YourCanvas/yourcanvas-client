import { writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { parseArgs } from "node:util";
import { type Key, standInConnectionEngine } from "./connection-engine.ts";
import { engineAnswerDrift } from "./contract.ts";

const { values } = parseArgs({ options: { "port-file": { type: "string" }, "host-key": { type: "string" } } });
let keys: Key[] = [];
let received = 0;
const engine = standInConnectionEngine({ keys: () => keys, hostKey: values["host-key"], driftFile: `${values["port-file"]}.drift`, onDisplay: (text) => console.log(`[display] ${JSON.stringify(text)}`) });
const server = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c);
  if (req.method === "PUT" && req.url === "/host/devices") {
    keys = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const answer = { received: ++received };
    engine.drift.note(engineAnswerDrift("PUT", "/host/devices", 200, answer));
    res.writeHead(200, { "content-type": "application/json" });
    return void res.end(JSON.stringify(answer));
  }
  await engine.handle(req, res, Buffer.concat(chunks));
});
server.on("upgrade", (req, socket) => engine.upgrade(req, socket));
server.listen(0, "127.0.0.1", () => writeFileSync(values["port-file"]!, String((server.address() as AddressInfo).port)));
process.on("SIGTERM", () => {
  server.close();
  server.closeAllConnections();
  process.exit(0);
});
