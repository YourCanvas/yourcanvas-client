import assert from "node:assert/strict";
import { test } from "node:test";
import { memoryBudget, mergeWslConfig, nestedOff, takeBack } from "../src/program/wsl-config.ts";

const GIB = 1024 ** 3;
const PC16 = 15.8 * GIB;
const PC32 = 31.8 * GIB;

test(".wslconfig: none yet, on a 16 GB PC: mirrored networking reachable from Windows at its own address, no idle stop and a 9 GB budget, and nothing else", () => {
  const { text, made } = mergeWslConfig("", PC16);
  assert.equal(text, "[wsl2]\nnetworkingMode=mirrored\nmemory=9GB\n\n[general]\ninstanceIdleTimeout=-1\n\n[experimental]\nhostAddressLoopback=true\n");
  assert.deepEqual(made, [
    { section: "wsl2", key: "networkingMode", was: null, set: "mirrored" },
    { section: "general", key: "instanceIdleTimeout", was: null, set: "-1" },
    { section: "experimental", key: "hostAddressLoopback", was: null, set: "true" },
    { section: "wsl2", key: "memory", was: null, set: "9GB" },
  ]);
  assert.equal(takeBack(text, made), "", "taking back leaves nothing of a file the app made");
});

test(".wslconfig: every other line, comment, CRLF and BOM stays; sections and keys match whatever their case; the person's own memory is never changed", () => {
  const was = "﻿# mine\r\n[WSL2]\r\nMemory=6GB\r\nNetworkingMode = NAT ; old\r\nguiApplications=false\r\n\r\n[experimental]\r\nautoMemoryReclaim=gradual\r\n";
  const { text, made } = mergeWslConfig(was, PC16);
  assert.equal(text, "﻿# mine\r\n[WSL2]\r\nMemory=6GB\r\nNetworkingMode = mirrored\r\nguiApplications=false\r\n\r\n[experimental]\r\nautoMemoryReclaim=gradual\r\nhostAddressLoopback=true\r\n\r\n[general]\r\ninstanceIdleTimeout=-1\r\n");
  assert.deepEqual(made.map((m) => [m.key, m.was]), [["networkingMode", "NAT ; old"], ["instanceIdleTimeout", null], ["hostAddressLoopback", null]]);
  assert.equal(takeBack(text, made), "﻿# mine\r\n[WSL2]\r\nMemory=6GB\r\nNetworkingMode = NAT ; old\r\nguiApplications=false\r\n\r\n[experimental]\r\nautoMemoryReclaim=gradual\r\n");
});

test(".wslconfig: a repeated section gets the key in each place it stands; a second merge changes nothing", () => {
  const was = "[wsl2]\nnetworkingMode=nat\n[general]\n[wsl2]\nnetworkingMode=nat\nmemory=12GB\n";
  const first = mergeWslConfig(was, PC32);
  assert.equal(first.text, "[wsl2]\nnetworkingMode=mirrored\n[general]\ninstanceIdleTimeout=-1\n[wsl2]\nnetworkingMode=mirrored\nmemory=12GB\n\n[experimental]\nhostAddressLoopback=true\n");
  assert.deepEqual(mergeWslConfig(first.text, PC32), { text: first.text, made: [] });
});

test(".wslconfig: taking back leaves a value the person changed since, and puts back what stood there before the app", () => {
  const { text, made } = mergeWslConfig("[general]\ninstanceIdleTimeout=60000\n", PC32);
  assert.equal(text, "[general]\ninstanceIdleTimeout=-1\n\n[wsl2]\nnetworkingMode=mirrored\n\n[experimental]\nhostAddressLoopback=true\n");
  const changed = text.replace("networkingMode=mirrored", "networkingMode=virtioproxy");
  assert.equal(takeBack(changed, made), "[general]\ninstanceIdleTimeout=60000\n\n[wsl2]\nnetworkingMode=virtioproxy\n");
  const two = [{ section: "wsl2", key: "networkingMode", was: null, set: "mirrored" }, { section: "general", key: "instanceIdleTimeout", was: null, set: "-1" }];
  assert.equal(takeBack("[wsl2]\n# mine\nnetworkingMode=mirrored\n[general]\ninstanceIdleTimeout=-1\n\n[x]\n", two), "[wsl2]\n# mine\n[x]\n", "a section with a comment left stays, as does one the person left empty; one emptied goes");
});

test("the memory budget: only where half the PC is under 9 GB and the PC has room for it", () => {
  assert.deepEqual([8, 15.8, 17.9, 31.8].map((g) => memoryBudget(g * GIB)), [undefined, "9GB", "9GB", undefined]);
});

test("nested virtualisation turned off by the person is seen, in any case and spacing", () => {
  assert.equal(nestedOff("[wsl2]\nnestedVirtualization = False\n"), true);
  assert.equal(nestedOff("[wsl2]\nnestedVirtualization=true\n"), false);
  assert.equal(nestedOff("[general]\nnestedVirtualization=false\n"), false, "only in [wsl2]");
  assert.equal(nestedOff(""), false);
});
