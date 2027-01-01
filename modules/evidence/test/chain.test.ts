import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { assessExecution } from "../domain/completeness.ts";
import { canonical, chainDigest, checkCheckpoints, recordDigest, sha256, signCheckpoint, verifyPackage, walk, START,
  type EvidenceRecord, type Package } from "../domain/chain.ts";

const TENANT = "11111111-1111-4111-8111-111111111111";

function chain(payloads: [producer: string, state: string | null, body: object][]): EvidenceRecord[] {
  let previous = START;
  return payloads.map(([producer, subjectState, body], i) => {
    const payload = JSON.stringify(body);
    const base = {
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, tenant: TENANT, seq: String(i + 1), producer, class: "execution",
      authority: "system_record", sourceRef: "x", subjectState, executionId: null, workflowId: null, correlationId: null, actor: null,
      dbUser: "mr_app", occurredAt: "1", capturedAt: "2", sealedAt: "3", payloadSha256: sha256(payload),
    };
    const record = recordDigest(base);
    previous = chainDigest(previous, record);
    return { ...base, record, chain: previous, payload, erased: false };
  });
}
const kinds = (records: EvidenceRecord[]) => walk(records, { seq: 0n, chain: START }).findings.map((f) => f.kind);
const sample = () => chain([["operation.requested", "approved", { approvals_required: 0 }], ["operation.dispatch", null, {}],
  ["operation.answer", "succeeded", {}], ["operation.state", "succeeded", {}]]);

test("field boundaries cannot be moved, and absent is not empty", () => {
  assert.notEqual(canonical(["ab", "c"]), canonical(["a", "bc"]));
  assert.notEqual(canonical([null]), canonical([""]));
});

test("an intact chain has no findings", () => assert.deepEqual(kinds(sample()), []));

test("changes, removals and reordering are reported", () => {
  const changed = sample();
  changed[1] = { ...changed[1]!, actor: "someone" };
  assert.deepEqual(kinds(changed), ["record_mismatch"]);
  const content = sample();
  content[0] = { ...content[0]!, payload: "{}" };
  assert.deepEqual(kinds(content), ["payload_mismatch"]);
  const removed = sample();
  removed.splice(1, 1);
  assert.ok(kinds(removed).includes("gap"));
  const swapped = sample();
  [swapped[1], swapped[2]] = [swapped[2]!, swapped[1]!];
  assert.ok(kinds(swapped).includes("chain_mismatch"));
});

test("erasure keeps the chain good; content that just vanished does not", () => {
  const records = sample();
  records[0] = { ...records[0]!, payload: null, erased: true };
  assert.deepEqual(kinds(records), []);
  records[0] = { ...records[0]!, erased: false };
  assert.deepEqual(kinds(records), ["payload_missing"]);
});

test("a signed checkpoint catches a rewritten or shortened chain", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ml-dsa-87");
  const keys = new Map([["k1", publicKey]]);
  const records = sample();
  const head = records.at(-1)!;
  const checkpoint = { seq: head.seq, chain: head.chain, keyId: "k1", signature: signCheckpoint(privateKey, TENANT, head.seq, head.chain) };
  const seen = walk(records, { seq: 0n, chain: START }).chains;
  assert.deepEqual(checkCheckpoints([checkpoint], TENANT, seen, keys), []);
  const rewritten = chain([["operation.requested", "approved", { approvals_required: 9 }]]);
  assert.deepEqual(checkCheckpoints([checkpoint], TENANT, walk(rewritten, { seq: 0n, chain: START }).chains, keys).map((f) => f.kind), ["truncated"]);
  assert.deepEqual(checkCheckpoints([checkpoint], "another", seen, keys).map((f) => f.kind), ["bad_signature"]);

  const pack: Package = { format: "mr-evidence-1", tenant: TENANT, records: [records[2]!], start: { seq: "2", chain: records[1]!.chain },
    links: records.slice(2).map((r) => ({ seq: r.seq, record: r.record })), checkpoint };
  assert.deepEqual(verifyPackage(pack, keys), { findings: [], signed: true });
  assert.ok(verifyPackage({ ...pack, records: [{ ...records[2]!, subjectState: "failed" }] }, keys).findings.length > 0);
});

test("completeness does not call a partial history complete", () => {
  const good = assessExecution(sample(), { findings: [], waiting: 0, checkpointed: true });
  assert.equal(good.completeness, "complete");
  const unapproved = sample();
  unapproved[0] = { ...unapproved[0]!, payload: JSON.stringify({ approvals_required: 1 }) };
  assert.equal(assessExecution(unapproved, { findings: [], waiting: 0, checkpointed: true }).completeness, "incomplete");
  assert.equal(assessExecution(sample().slice(1), { findings: [], waiting: 0, checkpointed: true }).completeness, "unverifiable");
  assert.equal(assessExecution(sample(), { findings: [{ kind: "gap", seq: "2" }], waiting: 0, checkpointed: true }).completeness,
    "integrity_compromised");
});
