// The languages a workspace's knowledge is written in, from PostgreSQL's built-in text search configurations. None is chosen
// until someone who may publish chooses.
type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export async function knowledgeLanguages(tx: Tx): Promise<{ languages: string[]; available: string[] }> {
  await tx.query("SELECT app.require('knowledge.read')");
  const languages = rows<{ name: string }>(await tx.query(
    `SELECT c.cfgname AS name FROM app.knowledge_language s, unnest(s.languages) AS l (oid)
     JOIN pg_catalog.pg_ts_config c ON c.oid = l.oid ORDER BY 1`)).map((r) => r.name);
  const available = rows<{ name: string }>(await tx.query(
    `SELECT cfgname AS name FROM pg_catalog.pg_ts_config
     WHERE cfgnamespace = 'pg_catalog'::regnamespace AND cfgname <> 'simple' ORDER BY 1`)).map((r) => r.name);
  return { languages, available };
}

/** Empty turns stemming off. Every passage is indexed again, so this can take a while for a large library. */
export async function setKnowledgeLanguages(tx: Tx, languages: readonly string[]): Promise<void> {
  await tx.query("SELECT app.require('knowledge.publish')");
  await tx.query(
    `INSERT INTO app.knowledge_language (tenant_id, languages)
     VALUES (app.current_tenant(), ARRAY(SELECT ('pg_catalog.' || quote_ident(x))::regconfig FROM unnest($1::text[]) AS x))
     ON CONFLICT (tenant_id) DO UPDATE SET languages = EXCLUDED.languages`, [[...new Set(languages)]]);
}
