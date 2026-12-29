// Test helper: mint a token with the real library so database tests exercise the TypeScript <-> SQL contract.
// usage: node mint_token.mjs <tenantId> <kid> <keyHex> <nowSeconds> [ttlSeconds|-] [principalId|-] [mfa|-]
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";

const [tenantId, kid, keyHex, now, ttl, principalId, mfa] = process.argv.slice(2);
const some = (v) => (v && v !== "-" ? v : undefined);
process.stdout.write(mintTenantToken({
  tenantId, kid, key: Buffer.from(keyHex, "hex"), now: Number(now), ttlSeconds: some(ttl) ? Number(ttl) : undefined,
  principalId: some(principalId), mfa: mfa === "mfa" ? true : undefined,
}));
