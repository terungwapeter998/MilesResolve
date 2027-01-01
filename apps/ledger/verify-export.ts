// node apps/ledger/verify-export.ts <export file> <public key directory>
// Checks an exported package without the platform or its database. Exit 0 only if it is intact and signed.
import { readFileSync } from "node:fs";
import { sha256, verifyPackage, type Package } from "../../modules/evidence/api/index.ts";
import { publicKeys } from "./keys.ts";

const [file, keyDir] = process.argv.slice(2);
if (!file || !keyDir) {
  console.error("usage: node apps/ledger/verify-export.ts <export file> <public key directory>");
  process.exit(2);
}
const read = JSON.parse(readFileSync(file, "utf8")) as { sha256?: string; package: Package };
const digest = sha256(JSON.stringify(read.package));
const { findings, signed } = verifyPackage(read.package, publicKeys(keyDir));
console.log(JSON.stringify({ sha256: digest, matchesStatedDigest: digest === read.sha256, signed, records: read.package.records.length, findings }, null, 2));
console.log("Compare sha256 with the ledger's own export record. A selection can be intact and still leave records out.");
process.exit(findings.length === 0 && signed && digest === read.sha256 ? 0 : 1);
