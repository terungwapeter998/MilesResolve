// Console routes for Phase 14: datasets and labelling, runs and results, gate decisions, and production quality. Every read
// and write goes through the evaluation module, which asks the database for permission; held-out content is withheld there.
// Registering datasets and starting runs stay on the command line (apps/eval-admin): they need files and provider keys.
import {
  adjudicate, agreement, annotate, approveVersion, assess, cancelRun, datasets, decideGate, deprecateVersion, monitoring,
  regressionFor, review, reviewCases, reviewSample, runResults, runs, samples, SAMPLE_VERDICTS, setBaseline, setMonitoring,
  takeBaseline, type Profile,
} from "../../modules/evaluation/api/index.ts";
import { observations, windowOf } from "../shared/quality.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const name = (v: unknown) => {
  if (typeof v !== "string" || !/^[a-z][a-z0-9_.-]{2,79}$/.test(v)) throw new BadRequest("that is not a dataset name");
  return v;
};
const caseId = (v: unknown) => {
  if (typeof v !== "string" || !/^[A-Za-z0-9_.-]{1,80}$/.test(v)) throw new BadRequest("that is not a case id");
  return v;
};
const count = (v: unknown, min: number, max: number) => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new BadRequest("a number is out of range");
  return v as number;
};
const optional = (v: unknown, min: number, max: number) => (v === null ? null : count(v, min, max));
const reason = (v: unknown) => {
  if (typeof v !== "string" || v.trim().length < 20 || v.length > 1000) throw new BadRequest("give a reason of at least 20 characters");
  return v.trim();
};
const label = (v: unknown) => {
  if (typeof v !== "object" || v === null || Array.isArray(v) || Object.keys(v).length === 0 || Object.keys(v).length > 20
      || Object.values(v).some((x) => !["string", "number", "boolean"].includes(typeof x))) {
    throw new BadRequest("a label is a set of field values");
  }
  return v as Record<string, unknown>;
};
const note = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || v.length > 2000) throw new BadRequest("a note is up to 2000 characters");
  return v;
};
const profile = (v: unknown) => {
  if (typeof v !== "object" || v === null || !Array.isArray((v as Profile).criteria)) throw new BadRequest("give a gate profile");
  return v as Profile;
};
const version = (i: Input) => [name(i.ids[0]), count(Number(i.ids[1]), 1, 1_000_000)] as const;

/** The window the workspace set; a week is only what is shown before anyone has. */
async function current(tx: Tx) {
  await tx.query("SELECT app.require('evaluation.read')");
  const settings = await monitoring(tx);
  const [from, to] = windowOf(settings.windowDays ?? 7);
  return { settings, from, to, seen: await observations(tx, from, to) };
}

async function quality(tx: Tx) {
  const { settings, from, to, seen } = await current(tx);
  return { settings, from, to, signals: await assess(tx, seen, settings) };
}

export const evaluationRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/evaluation\/datasets$/, (tx) => datasets(tx)],
  ["GET", /^\/api\/evaluation\/datasets\/([^/]+)\/(\d+)$/, (tx, i) =>
    reviewCases(tx, ...version(i), count(Number(i.query.get("page") ?? "0"), 0, 1000))],
  ["GET", /^\/api\/evaluation\/datasets\/([^/]+)\/(\d+)\/agreement$/, (tx, i) => agreement(tx, ...version(i))],
  ["POST", /^\/api\/evaluation\/datasets\/([^/]+)\/(\d+)\/annotations$/, (tx, i) =>
    annotate(tx, ...version(i), caseId(i.body.caseId), label(i.body.label), note(i.body.note))],
  ["POST", /^\/api\/evaluation\/datasets\/([^/]+)\/(\d+)\/adjudications$/, (tx, i) =>
    adjudicate(tx, ...version(i), caseId(i.body.caseId), label(i.body.label), reason(i.body.reason))],
  ["POST", /^\/api\/evaluation\/datasets\/([^/]+)\/(\d+)\/approve$/, (tx, i) => approveVersion(tx, ...version(i))],
  ["POST", /^\/api\/evaluation\/datasets\/([^/]+)\/(\d+)\/deprecate$/, (tx, i) => deprecateVersion(tx, ...version(i))],
  ["GET", /^\/api\/evaluation\/runs$/, (tx) => runs(tx)],
  ["GET", /^\/api\/evaluation\/runs\/([^/]+)$/, (tx, i) => runResults(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/evaluation\/runs\/([^/]+)\/regression$/, async (tx, i) => (await regressionFor(tx, uuid(i.ids[0]))) ?? {}],
  ["POST", /^\/api\/evaluation\/runs\/([^/]+)\/reviews$/, (tx, i) => {
    if (i.body.verdict !== "pass" && i.body.verdict !== "fail") throw new BadRequest("say pass or fail");
    return review(tx, uuid(i.ids[0]), caseId(i.body.caseId), i.body.verdict, reason(i.body.reason), i.body.unsafe === true);
  }],
  ["POST", /^\/api\/evaluation\/runs\/([^/]+)\/cancel$/, (tx, i) => cancelRun(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/evaluation\/runs\/([^/]+)\/baseline$/, (tx, i) => setBaseline(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/evaluation\/runs\/([^/]+)\/gate$/, (tx, i) => decideGate(tx, uuid(i.ids[0]), profile(i.body.profile), reason(i.body.reason))],
  ["GET", /^\/api\/evaluation\/quality$/, quality],
  ["POST", /^\/api\/evaluation\/quality\/settings$/, (tx, i) => {
    const change = i.body.maxChange;
    if (change !== null && !(typeof change === "number" && change > 0 && change <= 1)) throw new BadRequest("the change is a share above 0, up to 1");
    return setMonitoring(tx, { windowDays: optional(i.body.windowDays, 1, 90), minSamples: optional(i.body.minSamples, 1, 1_000_000),
      maxChange: change, sampling: i.body.sampling === true, samplePerDay: optional(i.body.samplePerDay, 1, 500) }, reason(i.body.reason));
  }],
  ["POST", /^\/api\/evaluation\/quality\/baseline$/, async (tx) => {
    const { seen, from, to } = await current(tx);
    return { signals: await takeBaseline(tx, seen, from, to) };
  }],
  ["GET", /^\/api\/evaluation\/quality\/samples$/, (tx) => samples(tx)],
  ["POST", /^\/api\/evaluation\/quality\/samples\/([^/]+)$/, (tx, i) => {
    const verdict = SAMPLE_VERDICTS.find((v) => v === i.body.verdict);
    if (!verdict) throw new BadRequest("choose a verdict");
    return reviewSample(tx, uuid(i.ids[0]), verdict);
  }],
];
