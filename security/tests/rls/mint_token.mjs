// Test helper: mint a token with the real library so database tests exercise the TypeScript <-> SQL contract.
// usage: node mint_token.mjs <tenantId> <kid> <keyHex> <nowSeconds> [ttlSeconds]
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";

const [tenantId, kid, keyHex, now, ttl] = process.argv.slice(2);
process.stdout.write(mintTenantToken({
  tenantId, kid, key: Buffer.from(keyHex, "hex"), now: Number(now), ttlSeconds: ttl ? Number(ttl) : undefined,
}));
