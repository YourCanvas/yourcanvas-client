import assert from "node:assert/strict";
import { test } from "node:test";
import { qrModules, qrPath } from "../src/lib/qr.ts";

const HEX = "0123456789abcdef".repeat(4);
const LINK = `https://192.168.1.20:7443/#code=KX7PM-R4TQW-9HNVB-2CJ8D&certificate=${HEX}`;
const versionOf = (m: boolean[][]) => (m.length - 17) / 4;

function bchRemainder(value: number, poly: number): number {
  const top = 31 - Math.clz32(poly);
  for (let bit = 31 - Math.clz32(value); bit >= top; bit--) if ((value >>> bit) & 1) value ^= poly << (bit - top);
  return value;
}

function formatBits(m: boolean[][]): [number, number] {
  const n = m.length;
  const at = (x: number, y: number) => (m[y][x] ? 1 : 0);
  let a = 0;
  let b = 0;
  // First copy, around the top-left finder: bits 0–7 down column 8, bits 8–14 leftward along row 8.
  const first: [number, number][] = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  first.forEach(([x, y], i) => (a |= at(x, y) << i));
  for (let i = 0; i < 8; i++) b |= at(n - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) b |= at(8, n - 15 + i) << i;
  return [a, b];
}

function versionBits(m: boolean[][]): [number, number] {
  const n = m.length;
  let a = 0;
  let b = 0;
  for (let i = 0; i < 18; i++) {
    const x = n - 11 + (i % 3);
    const y = Math.floor(i / 3);
    a |= (m[y][x] ? 1 : 0) << i;
    b |= (m[x][y] ? 1 : 0) << i;
  }
  return [a, b];
}

test("the smallest version that holds the text", () => {
  assert.equal(qrModules("HELLO").length, 21);
  assert.equal(qrModules("a".repeat(14)).length, 21);
  assert.equal(qrModules("a".repeat(15)).length, 25);
  assert.equal(qrModules("a".repeat(120)).length, 45);
  assert.equal(qrModules(LINK).length, 49);
  assert.equal(qrModules((LINK + `&connect=connect.example.org:443&connectKey=${HEX}`).padEnd(330, "y")).length, 69);
  assert.equal(qrModules("a".repeat(2331)).length, 177);
});

test("finders in three corners and alternating timing patterns", () => {
  const m = qrModules(LINK);
  const n = m.length;
  const finder = (x0: number, y0: number) => {
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < 7; x++) {
        const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        assert.equal(m[y0 + y][x0 + x], d !== 2, `finder at ${x0},${y0}: module ${x},${y}`);
      }
    }
  };
  finder(0, 0);
  finder(n - 7, 0);
  finder(0, n - 7);
  for (let i = 8; i < n - 8; i++) {
    assert.equal(m[6][i], i % 2 === 0);
    assert.equal(m[i][6], i % 2 === 0);
  }
  assert.equal(m[n - 8][8], true, "the dark module");
});

test("the format bits read back as level M with a valid mask, twice", () => {
  for (const text of ["HELLO", LINK, "a".repeat(1000)]) {
    const [a, b] = formatBits(qrModules(text));
    assert.equal(a, b);
    const raw = a ^ 0x5412;
    assert.equal(bchRemainder(raw, 0x537), 0, "BCH check");
    assert.equal(raw >>> 13, 0b00, "level M");
  }
});

test("the version information reads back from version 7 on", () => {
  for (const text of [LINK, "a".repeat(1000), "a".repeat(2331)]) {
    const m = qrModules(text);
    const [a, b] = versionBits(m);
    assert.equal(a, b);
    assert.equal(a >>> 12, versionOf(m));
    assert.equal(bchRemainder(a, 0x1f25), 0, "BCH check");
  }
});

test("a short link matches the matrix that Apple's Vision decoded", () => {
  const expected = [
    "#######..#...##...#######",
    "#.....#..#.#..###.#.....#",
    "#.###.#.##.##.###.#.###.#",
    "#.###.#.#.##..##..#.###.#",
    "#.###.#.#.#..##.#.#.###.#",
    "#.....#.#.#.#..#..#.....#",
    "#######.#.#.#.#.#.#######",
    "........##.##..##........",
    "#.#####.....#..#..#####..",
    "###.##...###.#..#......#.",
    "#...###..##.######.#.#.##",
    "##.###....##.#..#.......#",
    "..###.##.#.##.#..##.#.###",
    "##......###.....#..#.#.#.",
    "#..#####.####..##.####.##",
    "#.#..#..##.#..#....##...#",
    "#.....#....#...######.#..",
    "........#.#.#####...##...",
    "#######..##..##.#.#.#.###",
    "#.....#.#...##..#...##.#.",
    "#.###.#.###.#.#######.#.#",
    "#.###.#.##......#.#.#####",
    "#.###.#.##.##..#.....##.#",
    "#.....#....#..####.###..#",
    "#######.#..#...#.#.######",
  ];
  assert.deepEqual(qrModules("https://a.b/#code=X").map((row) => row.map((d) => (d ? "#" : ".")).join("")), expected);
});

test("a text that does not fit version 40-M throws a plain sentence", () => {
  assert.throws(() => qrModules("a".repeat(2332)), /too long for a QR code/);
});

test("the path covers exactly the dark modules", () => {
  const m = qrModules(LINK);
  const d = qrPath(m);
  let area = 0;
  for (const [, w] of d.matchAll(/h(\d+)v1h-\1z/g)) area += Number(w);
  assert.equal(d.match(/M/g)?.length, d.match(/z/g)?.length);
  assert.equal(area, m.flat().filter(Boolean).length);
});
