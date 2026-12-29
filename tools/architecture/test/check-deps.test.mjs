import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { checkDependencies } from "../check-deps.mjs";

// Each case writes real source files and checks what the checker finds in them.
function repo(files, config) {
  const root = mkdtempSync(join(tmpdir(), "mr-arch-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  const base = { modulesRoot: "modules", shared: ["libs/shared"], forbidTransitive: [], domainForbidden: [], modules: {} };
  return { root, config: { ...base, ...config }, done: () => rmSync(root, { recursive: true, force: true }) };
}
const rules = (r) => r.violations.map((v) => v.rule).sort();

function run(files, config) {
  const r = repo(files, config);
  try { return checkDependencies({ repoRoot: r.root, config: r.config }); } finally { r.done(); }
}

const MODS = { modules: { orders: { allow: ["customers"] }, customers: { allow: [] } } };

test("a clean module graph has no violations", () => {
  const r = run({
    "modules/orders/service.ts": 'import { find } from "../customers/api/index.ts"; export const a = find;',
    "modules/customers/api/index.ts": "export const find = 1;",
    "modules/customers/internal/repo.ts": 'import { x } from "./helper.ts"; export const y = x;',
    "modules/customers/internal/helper.ts": "export const x = 1;",
  }, MODS);
  assert.deepEqual(r.violations, []);
  assert.equal(r.filesChecked, 4);
});

test("FF-01: reaching into another module's internals is a violation", () => {
  const r = run({
    "modules/orders/service.ts": 'import { q } from "../customers/internal/repo.ts";',
    "modules/customers/internal/repo.ts": "export const q = 1;",
  }, MODS);
  assert.deepEqual(rules(r), ["FF-01"]);
  assert.match(r.violations[0].file, /orders[\\/]service\.ts$/);
});

test("FF-01: importing a module that is not in the allow list is a violation even through its api", () => {
  const r = run({
    "modules/customers/x.ts": 'import { a } from "../orders/api/index.ts";',
    "modules/orders/api/index.ts": "export const a = 1;",
  }, MODS);
  assert.deepEqual(rules(r), ["FF-01"]);
});

test("FF-02: a dependency cycle between modules is a violation", () => {
  const r = run({
    "modules/orders/a.ts": 'import { c } from "../customers/api/index.ts";',
    "modules/customers/api/index.ts": 'import { o } from "../../orders/api/index.ts"; export const c = o;',
    "modules/orders/api/index.ts": "export const o = 1;",
  }, { modules: { orders: { allow: ["customers"] }, customers: { allow: ["orders"] } } });
  assert.ok(rules(r).includes("FF-02"), JSON.stringify(r.violations));
});

test("FF-03: a forbidden transitive path is a violation", () => {
  const cfg = {
    modules: { intelligence: { allow: ["mid"] }, mid: { allow: ["execution"] }, execution: { allow: [] } },
    forbidTransitive: [{ rule: "FF-03", from: "intelligence", to: "execution" }],
  };
  const r = run({
    "modules/intelligence/a.ts": 'import "../mid/api/index.ts";',
    "modules/mid/api/index.ts": 'import "../../execution/api/index.ts";',
    "modules/execution/api/index.ts": "export {};",
  }, cfg);
  assert.deepEqual(rules(r), ["FF-03"]);
});

test("FF-06: a domain directory may not import I/O or framework modules; other directories may", () => {
  const cfg = { modules: { orders: { allow: [] } }, domainForbidden: ["node:fs", "pg", "@nestjs/*"] };
  const r = run({
    "modules/orders/domain/rules.ts": 'import fs from "node:fs"; import pg from "pg"; import { Injectable } from "@nestjs/common";',
    "modules/orders/infra/store.ts": 'import fs from "node:fs";',
  }, cfg);
  assert.deepEqual(rules(r), ["FF-06", "FF-06", "FF-06"]);
  assert.ok(r.violations.every((v) => /domain/.test(v.file)));
});

test("imports are found in every form: export-from, require, literal dynamic import", () => {
  const r = run({
    "modules/orders/a.ts": 'export * from "../customers/internal/r.ts";',
    "modules/orders/b.js": 'const x = require("../customers/internal/r.ts");',
    "modules/orders/c.mjs": 'const x = await import("../customers/internal/r.ts");',
    "modules/customers/internal/r.ts": "export const q = 1;",
  }, MODS);
  assert.deepEqual(rules(r), ["FF-01", "FF-01", "FF-01"]);
});

test("a non-literal dynamic import or require cannot be checked and fails closed", () => {
  const r = run({
    "modules/orders/a.ts": "const n = 'x'; await import('../customers/' + n); require(n);",
  }, MODS);
  assert.deepEqual(rules(r), ["FF-00", "FF-00"]);
});

test("imports inside comments and strings are not imports", () => {
  const r = run({
    "modules/orders/a.ts": '// import "../customers/internal/r.ts"\n/* require("../customers/internal/r.ts") */\nconst s = \'import x from "../customers/internal/r.ts"\';',
    "modules/customers/internal/r.ts": "export {};",
  }, MODS);
  assert.deepEqual(r.violations, []);
});

test("a relative import leaving the module for a path that is neither a module nor shared is a violation", () => {
  const r = run({
    "modules/orders/a.ts": 'import "../../tools/helper.ts"; import "../../libs/shared/ok.ts";',
    "tools/helper.ts": "export {};",
    "libs/shared/ok.ts": "export {};",
  }, MODS);
  assert.deepEqual(rules(r), ["FF-01"]);
  assert.match(r.violations[0].message, /tools/);
});

test("a directory under the modules root that is not registered fails closed", () => {
  const r = run({ "modules/rogue/a.ts": "export {};" }, MODS);
  assert.deepEqual(rules(r), ["FF-00"]);
});

test("a configuration that allows an unknown module is rejected, not ignored", () => {
  assert.throws(() => run({}, { modules: { orders: { allow: ["ghost"] } } }), /ghost/);
});

test("type-only and third-party imports are allowed", () => {
  const r = run({
    "modules/orders/a.ts": 'import type { T } from "zod"; import { createHash } from "node:crypto";',
  }, MODS);
  assert.deepEqual(r.violations, []);
});

test("an unreadable or syntactically broken source file is reported, not skipped", () => {
  const r = run({ "modules/orders/a.ts": 'import { from "' }, MODS);
  assert.ok(r.violations.length >= 1 || r.parseErrors?.length >= 1);
});

test("a symlink inside a module could hide a boundary crossing, so it fails closed", async () => {
  const { symlinkSync } = await import("node:fs");
  const r = repo({ "modules/customers/internal/repo.ts": "export const q = 1;", "modules/orders/a.ts": "export {};" }, MODS);
  try {
    // Fails (does not skip) where a link cannot be made, so a platform cannot silently drop this check.
    symlinkSync(join(r.root, "modules/customers/internal"), join(r.root, "modules/orders/link"),
      process.platform === "win32" ? "junction" : "dir");
    const out = checkDependencies({ repoRoot: r.root, config: r.config });
    assert.deepEqual(rules(out), ["FF-00"]);
  } finally { r.done(); }
});
