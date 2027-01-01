// Starting points the platform owns. Using one copies it into a tenant's own draft, which records where it came from;
// there is no live link, so a later platform version never changes a tenant's configuration by itself. Pure.

export interface Template { id: string; version: number; kind: "workflow" | "sla_targets" | "policy_parameters"; title: string; content: unknown }

const node = (id: string, type: string, x: number, y: number, config: Record<string, unknown> = {}) => ({ id, type, x, y, config });
const next = (from: string, to: string, port = "next") => ({ from, to, port });

export const TEMPLATES: readonly Template[] = [
  { id: "missing_delivery_escalation", version: 1, kind: "workflow", title: "Missing delivery escalation", content: {
    start: "check",
    nodes: [
      node("check", "task", 40, 60, { title: "Check the carrier's tracking", timeoutMinutes: 240, onTimeout: "continue" }),
      node("carrier", "signal", 260, 60, { signal: "carrier_replied", timeoutMinutes: 2880, onTimeout: "continue" }),
      node("resolve", "task", 480, 60, { title: "Agree a remedy with the customer", timeoutMinutes: 1440, onTimeout: "fail" }),
      node("done", "end", 700, 60)],
    edges: [next("check", "carrier"), next("carrier", "resolve"), next("resolve", "done")],
    tests: [{ id: "carrier_silent", answers: { carrier: "timeout" }, expect: "succeeded" },
      { id: "nobody_agrees", answers: { resolve: "timeout" }, expect: "failed" }] } },
  { id: "damaged_product_review", version: 1, kind: "workflow", title: "Damaged product handling", content: {
    start: "inspect",
    nodes: [
      node("inspect", "task", 40, 60, { title: "Look at the photographs of the damage", timeoutMinutes: 1440, onTimeout: "fail" }),
      node("manager", "approval", 260, 60, { approvals: 1, expiresMinutes: 2880 }),
      node("done", "end", 480, 60),
      node("explain", "task", 260, 200, { title: "Explain to the customer why not", timeoutMinutes: 1440, onTimeout: "fail" })],
    edges: [next("inspect", "manager"), next("inspect", "explain", "declined"), next("manager", "done"), next("explain", "done")],
    tests: [{ id: "accepted", answers: {}, expect: "succeeded" }, { id: "not_damaged", answers: { inspect: "declined" }, expect: "succeeded" }] } },
  { id: "onboarding_checks", version: 1, kind: "workflow", title: "Customer onboarding checks", content: {
    start: "checks",
    nodes: [
      node("checks", "parallel", 40, 60, { tasks: ["Verify the contact details", "Record the preferred language"], signals: [],
        timeoutMinutes: 4320, onTimeout: "fail" }),
      node("done", "end", 260, 60)],
    edges: [next("checks", "done")], tests: [] } },
  { id: "standard_service_levels", version: 1, kind: "sla_targets", title: "Retail service levels", content: { targets: [
    { priority: 1, firstResponseMinutes: 30, resolutionMinutes: 240, warningPercent: 80, pauseOnCustomer: true, pauseOnExternal: false },
    { priority: 2, firstResponseMinutes: 120, resolutionMinutes: 1440, warningPercent: 80, pauseOnCustomer: true, pauseOnExternal: false },
    { priority: 3, firstResponseMinutes: 480, resolutionMinutes: 2880, warningPercent: 80, pauseOnCustomer: true, pauseOnExternal: false },
    { priority: 4, firstResponseMinutes: 1440, resolutionMinutes: 7200, warningPercent: 80, pauseOnCustomer: true, pauseOnExternal: false }] } },
  { id: "thirty_day_returns", version: 1, kind: "policy_parameters", title: "Thirty day returns",
    content: { template: "return_window", parameters: { windowDays: 30 } } },
];
