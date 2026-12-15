const release = (v: string) => {
  const m = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(v);
  return m && { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4]?.slice(1) };
};

export function appBehind(app: string | undefined, home: string | undefined): boolean {
  const a = app ? release(app) : null;
  const h = home ? release(home) : null;
  if (!a || !h) return false;
  for (let i = 0; i < 3; i++) if (a.core[i] !== h.core[i]) return a.core[i]! < h.core[i]!;
  if (a.pre === undefined || a.pre === h.pre) return false;
  return h.pre === undefined || a.pre.localeCompare(h.pre, "en", { numeric: true }) < 0;
}
