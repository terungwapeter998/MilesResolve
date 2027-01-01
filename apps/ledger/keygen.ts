// node apps/ledger/keygen.ts <key directory> <new key id>
// Makes an ML-DSA-87 (post-quantum) pair and makes it the active one. Earlier public keys stay, so earlier checkpoints still verify.
import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, id] = process.argv.slice(2);
if (!dir || !id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
  console.error("usage: node apps/ledger/keygen.ts <key directory> <new key id>");
  process.exit(2);
}
const { publicKey, privateKey } = generateKeyPairSync("ml-dsa-87");
mkdirSync(join(dir, "public"), { recursive: true });
writeFileSync(join(dir, `${id}.key`), privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 });
writeFileSync(join(dir, "public", `${id}.pem`), publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
writeFileSync(join(dir, "active"), `${id}\n`);
console.log(`active key is now ${id}`);
