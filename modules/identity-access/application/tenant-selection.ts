// Tenant selection: the client names a tenant, the server decides. A tenant token is minted only for an active membership
// of an authenticated principal in an active tenant. Every refusal looks the same, so a caller cannot learn which tenants exist.
export interface SelectionPorts {
  tenantState(tenantId: string): Promise<string | undefined>;
  membershipStatus(principalId: string, tenantId: string): Promise<string | undefined>;
  mintToken(tenantId: string, principalId: string): string;
}
export type Selection = { ok: true; token: string } | { ok: false; internalReason: string; publicMessage: "tenant not available" };

export async function selectTenant(ports: SelectionPorts, input: { principalId: string; tenantId: string }): Promise<Selection> {
  const refuse = (internalReason: string): Selection => ({ ok: false, internalReason, publicMessage: "tenant not available" });
  const { principalId, tenantId } = input;
  try {
    if (!principalId || !tenantId) return refuse("missing input");
    if ((await ports.tenantState(tenantId)) !== "active") return refuse("tenant is not active or unknown");
    if ((await ports.membershipStatus(principalId, tenantId)) !== "active") return refuse("no active membership");
    return { ok: true, token: ports.mintToken(tenantId, principalId) };
  } catch {
    return refuse("dependency failed"); // fail closed
  }
}
