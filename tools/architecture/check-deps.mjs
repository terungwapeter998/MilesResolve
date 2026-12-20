// Architecture fitness checker for Phase 2 FF-01, FF-02, FF-03/FF-04 and FF-06 (docs/engineering/phase-4/15).
// It parses real source files with the TypeScript parser and inspects their actual imports.
// Anything it cannot analyse is reported as FF-00 (fail closed): non-literal imports, syntax errors,
// unregistered module directories.
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join, resolve, relative, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const posix = (p) => p.split(sep).join("/");

function validate(config) {
  const names = new Set(Object.keys(config.modules ?? {}));
  for (const [name, def] of Object.entries(config.modules ?? {})) {
    for (const dep of def.allow ?? []) {
      if (!names.has(dep)) throw new Error(`module "${name}" allows unknown module "${dep}"`);
    }
  }
}

function walk(dir, out = [], links = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = join(dir, entry.name);
    if (entry.isSymbolicLink()) links.push(full); // never followed: a link can hide a boundary crossing
    else if (entry.isDirectory()) walk(full, out, links);
    else if (SOURCE.test(entry.name)) out.push(full);
  }
  return out;
}

// Returns { specs: [{text, typeOnly}], opaque: [line], syntax: [message] }
function imports(file, text) {
  const kind = /\.tsx$/.test(file) ? ts.ScriptKind.TSX : /\.jsx$/.test(file) ? ts.ScriptKind.JSX
    : /\.[cm]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const syntax = ts.transpileModule(text, { fileName: file, reportDiagnostics: true,
    compilerOptions: { allowJs: true, module: ts.ModuleKind.ESNext } }).diagnostics
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, " "));
  const specs = [];
  const opaque = [];
  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier
        && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const typeOnly = ts.isImportDeclaration(node) ? !!node.importClause?.isTypeOnly : !!node.isTypeOnly;
      specs.push({ text: node.moduleSpecifier.text, typeOnly });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
               && ts.isStringLiteralLike(node.moduleReference.expression)) {
      specs.push({ text: node.moduleReference.expression.text, typeOnly: false });
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isRequire = ts.isIdentifier(callee) && callee.text === "require";
      if (isRequire || callee.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = node.arguments[0];
        if (arg && ts.isStringLiteralLike(arg)) specs.push({ text: arg.text, typeOnly: false });
        else opaque.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { specs, opaque, syntax };
}

function matchesPattern(spec, pattern) {
  return pattern.endsWith("*") ? spec.startsWith(pattern.slice(0, -1)) : spec === pattern;
}

function sccs(edges, nodes) {
  let index = 0;
  const stack = [], on = new Set(), idx = new Map(), low = new Map(), out = [];
  const strong = (v) => {
    idx.set(v, index); low.set(v, index); index++; stack.push(v); on.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!idx.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1) out.push(comp.sort());
    }
  };
  for (const v of nodes) if (!idx.has(v)) strong(v);
  return out;
}

function path(edges, from, to) {
  const seen = new Set([from]);
  const queue = [[from]];
  while (queue.length) {
    const p = queue.shift();
    const last = p[p.length - 1];
    if (last === to) return p;
    for (const n of edges.get(last) ?? []) if (!seen.has(n)) { seen.add(n); queue.push([...p, n]); }
  }
  return null;
}

export function checkDependencies({ repoRoot, config }) {
  validate(config);
  const violations = [];
  const add = (rule, file, message) => violations.push({ rule, file: relative(repoRoot, file) || file, message });
  const modulesRoot = resolve(repoRoot, config.modulesRoot);
  const shared = (config.shared ?? []).map((p) => resolve(repoRoot, p));
  const registered = new Set(Object.keys(config.modules));
  const edges = new Map([...registered].map((m) => [m, new Set()]));
  let filesChecked = 0;

  if (existsSync(modulesRoot)) {
    for (const entry of readdirSync(modulesRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && !registered.has(entry.name)) {
        add("FF-00", join(modulesRoot, entry.name), `directory "${entry.name}" is not registered in the module map`);
      }
    }
  }

  for (const name of registered) {
    const dir = join(modulesRoot, name);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) continue;
    const allow = new Set(config.modules[name].allow ?? []);
    const links = [];
    const files = walk(dir, [], links);
    for (const link of links) add("FF-00", link, "symbolic link or junction inside a module is not allowed (it can hide a boundary crossing)");
    for (const file of files) {
      filesChecked++;
      const { specs, opaque, syntax } = imports(file, readFileSync(file, "utf8"));
      for (const m of syntax) add("FF-00", file, `syntax error, file cannot be analysed: ${m}`);
      for (const line of opaque) add("FF-00", file, `non-literal import or require at line ${line} cannot be checked`);
      const inDomain = posix(relative(join(dir, "domain"), file)).startsWith("..") === false;
      for (const { text } of specs) {
        if (!text.startsWith(".")) {
          if (inDomain) {
            const hit = (config.domainForbidden ?? []).find((p) => matchesPattern(text, p));
            if (hit) add("FF-06", file, `domain code imports "${text}" (forbidden: ${hit})`);
          }
          continue;
        }
        const target = resolve(dirname(file), text);
        const relToModules = posix(relative(modulesRoot, target));
        if (!relToModules.startsWith("..") && relToModules !== "") {
          const [targetModule, ...rest] = relToModules.split("/");
          if (targetModule === name) continue;
          edges.get(name)?.add(targetModule);
          if (!registered.has(targetModule)) {
            add("FF-00", file, `imports unregistered module "${targetModule}"`);
          } else if (!allow.has(targetModule)) {
            add("FF-01", file, `module "${name}" may not depend on "${targetModule}" (not in allow list)`);
          } else if (rest[0] !== "api") {
            add("FF-01", file, `import "${text}" reaches into internals of "${targetModule}"; use its api`);
          }
        } else if (!shared.some((s) => !relative(s, target).startsWith(".."))) {
          add("FF-01", file, `import "${text}" leaves module "${name}" for ${posix(relative(repoRoot, target))}, which is neither a module api nor shared`);
        }
      }
    }
  }

  for (const comp of sccs(edges, registered)) {
    add("FF-02", modulesRoot, `dependency cycle between modules: ${comp.join(" <-> ")}`);
  }
  for (const rule of config.forbidTransitive ?? []) {
    if (!registered.has(rule.from) || !registered.has(rule.to)) continue;
    const found = path(edges, rule.from, rule.to);
    if (found) add(rule.rule, modulesRoot, `"${rule.from}" reaches "${rule.to}" through ${found.join(" -> ")}`);
  }
  return { violations, filesChecked };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const mapPath = join(repoRoot, "architecture", "module-map.json");
  if (!existsSync(mapPath)) {
    console.error(`architecture check FAILED CLOSED: ${posix(relative(repoRoot, mapPath))} is missing`);
    process.exit(2);
  }
  let result;
  try {
    result = checkDependencies({ repoRoot, config: JSON.parse(readFileSync(mapPath, "utf8")) });
  } catch (error) {
    console.error(`architecture check FAILED CLOSED: ${error.message}`);
    process.exit(2);
  }
  for (const v of result.violations) console.error(`${v.rule} ${v.file}: ${v.message}`);
  const modules = Object.keys(JSON.parse(readFileSync(mapPath, "utf8")).modules).length;
  console.log(`architecture: ${modules} registered module(s), ${result.filesChecked} file(s) checked, ${result.violations.length} violation(s)`);
  process.exit(result.violations.length ? 1 : 0);
}
