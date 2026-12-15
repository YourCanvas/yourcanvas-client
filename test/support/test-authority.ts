import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const openssl = (args: string[]) => execFileSync("openssl", args, { stdio: "ignore" });

export function testAuthority(dir: string, label = "authority") {
  const at = path.join(dir, label);
  mkdirSync(at, { recursive: true });
  const file = path.join(at, "ca.pem");
  const caKey = path.join(at, "ca-key.pem");
  openssl(["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-subj", "/CN=yourcanvas test authority",
    "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign", "-days", "2", "-keyout", caKey, "-out", file]);
  let serial = 0;
  return {
    file,
    cert: readFileSync(file, "utf8"),
    issue(name: string): { cert: string; key: string } {
      const n = ++serial;
      const [key, csr, cert, ext] = ["key.pem", "csr", "cert.pem", "ext"].map((f) => path.join(at, `${n}-${f}`)) as [string, string, string, string];
      writeFileSync(ext, `subjectAltName=DNS:${name}\nextendedKeyUsage=serverAuth\n`);
      openssl(["req", "-new", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-subj", `/CN=${name}`, "-keyout", key, "-out", csr]);
      openssl(["x509", "-req", "-in", csr, "-CA", file, "-CAkey", caKey, "-set_serial", String(1000 + n), "-days", "2", "-extfile", ext, "-out", cert]);
      return { cert: readFileSync(cert, "utf8"), key: readFileSync(key, "utf8") };
    },
  };
}
