import { mkdirSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import type { Coded } from "@yourcanvas/protocol/codes";
import { supervisorSocket } from "@yourcanvas/protocol/socket-folder";

type Reply = { ok: boolean; answer?: unknown; error?: string; coded?: Coded };

export async function standInSupervisorSocket(home: string, answer: () => Reply | "silent", thisMachine?: (device: unknown) => Reply, state?: () => Reply) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const asked: string[] = [];
  const machines: unknown[] = [];
  const open = new Set<net.Socket>();
  const server = net.createServer((conn) => {
    open.add(conn);
    conn.on("close", () => open.delete(conn));
    conn.on("error", () => {});
    let line = "";
    conn.setEncoding("utf8");
    conn.on("data", (d) => {
      line += d;
      if (!line.includes("\n")) return;
      const { command, device } = JSON.parse(line.slice(0, line.indexOf("\n")));
      asked.push(command);
      if (command === "this-machine") machines.push(device);
      const reply = command === "pairing-link" ? answer()
        : command === "this-machine" ? (thisMachine?.(device) ?? { ok: false, error: "There is no paired person's device with this id.", coded: { code: "device not paired" } })
        : command === "state" && state ? state()
        : { ok: false, error: `There is no command ${JSON.stringify(command)}.` };
      if (reply !== "silent") conn.end(`${JSON.stringify(reply)}\n`);
    });
  });
  const socket = supervisorSocket(home);
  mkdirSync(path.dirname(socket), { mode: 0o700 });
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  return {
    asked,
    machines,
    close: () => new Promise<void>((resolve) => {
      for (const c of open) c.destroy();
      server.close(() => (rmSync(path.dirname(socket), { recursive: true, force: true }), resolve()));
    }),
  };
}
