// Electron's fs takes an .asar file for an archive; a small update copies the app's app.asar as a plain file, so the
// protocol's sync module gets Electron's original-fs. Everything else keeps the fs that reads the app's own files.
import fs from "node:fs";
import type { Plugin } from "vite";

const SYNC = /[\\/]@yourcanvas[\\/]protocol[\\/]dist[\\/]sync\.js$/;
const PLAIN = "\0plain-fs:";
const names = (module: object) => Object.keys(module).filter((name) => /^[A-Za-z_$][\w$]*$/.test(name)).join(", ");

export function plainFs(): Plugin {
  return {
    name: "plain-fs",
    enforce: "pre",
    resolveId(source, importer) {
      if (importer && SYNC.test(importer) && (source === "node:fs" || source === "node:fs/promises")) return `${PLAIN}${source}`;
      return null;
    },
    load(id) {
      if (id === `${PLAIN}node:fs`) return `import fs from "original-fs";\nexport default fs;\nexport const { ${names(fs)} } = fs;\n`;
      if (id === `${PLAIN}node:fs/promises`) return `import fs from "original-fs";\nexport default fs.promises;\nexport const { ${names(fs.promises)} } = fs.promises;\n`;
      return null;
    },
  };
}
