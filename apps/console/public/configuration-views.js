"use strict";
// Configuration: drafts, the workflow canvas, checks, approval and publication. Forms are drawn from the server's schema, and
// the server checks everything again: what this screen allows or hides is a convenience, never a control. Server text is
// written as text, never markup.
(() => {
  const button = (label, work, attrs = {}) => h("button", { type: "button", onclick: run(work), ...attrs }, label);
  const field = (label, control) => h("label", null, `${label} `, control);
  const input = (attrs) => h("input", { autocomplete: "off", ...attrs });
  const select = (values, current, attrs = {}) => {
    const el = h("select", attrs, ...values.map(([value, label]) => h("option", { value }, label)));
    el.value = current ?? "";
    return el;
  };
  const words = (v) => v.replaceAll("_", " ");
  const KIND = { workflow: "Workflow", sla_targets: "Service levels", policy_parameters: "Policy parameters", voice_policy: "Voice settings",
    voice_agent: "Voice agent" };
  const clone = (v) => JSON.parse(JSON.stringify(v));
  let schema = null;
  const base = (id, v, suffix = "") => `/api/configurations/${id}/versions/${v}${suffix}`;

  // ---- list ------------------------------------------------------------------------------------------------------------------
  async function openConfiguration() {
    const [found, described] = await Promise.all([api("/api/configurations"), api("/api/configurations/schema")]);
    schema = described;
    const kind = select(Object.entries(KIND), "workflow");
    const name = input({ maxlength: 60, pattern: "[a-z][a-z0-9_\\-]{2,59}", required: true });
    const title = input({ maxlength: 120, required: true });
    const template = select([["", "Start empty"]], "");
    const offer = () => template.replaceChildren(h("option", { value: "" }, "Start empty"),
      ...found.templates.filter((t) => t.kind === kind.value).map((t) => h("option", { value: t.id }, t.title)));
    kind.addEventListener("change", offer);
    offer();
    const imported = h("textarea", { rows: 3, spellcheck: "false" });
    show(
      h("h2", null, "Configuration"),
      table(["Title", "Kind", "Testing", "Staging", "Production", "Draft", ""], found.configurations.map((c) => [c.title, KIND[c.kind],
        c.active.testing ?? "", c.active.staging ?? "", c.active.production ?? "", c.draft ?? "", button("Open", () => openOne(c.id))]),
        "Nothing configured yet."),
      h("h3", null, "New configuration"),
      field("Kind", kind), field("Name (lower case; fixed once made)", name), field("Title", title), field("Start from", template),
      h("details", null, h("summary", null, "Import a document instead"), field("Exported content (JSON)", imported)),
      h("div", { class: "actions" }, button("Create draft", async () => {
        const made = await api("/api/configurations", { kind: kind.value, name: name.value, title: title.value, note: "first draft",
          ...(template.value ? { template: template.value } : {}),
          ...(imported.value.trim() ? { content: JSON.parse(imported.value) } : {}) });
        await openOne(made.id);
      }, { class: "primary" })));
  }

  // ---- one configuration -----------------------------------------------------------------------------------------------------
  async function openOne(id) {
    const c = await api(`/api/configurations/${id}`);
    const out = h("div");
    const publishTo = (v, environment, action) => async () => {
      const reason = await ask(`${action === "rollback" ? "Roll back" : "Publish"} version ${v.version} to ${environment}`,
        environment === "production" ? "It takes effect for new work at once. An approval of exactly this version is used." : "Nothing live changes.", "Confirm");
      if (!reason) return;
      let grantId = null;
      if (environment === "production") {
        const mine = (await api("/api/authorization/decisions")).filter((d) => d.resourceId === v.id && d.operation === v.approval.operation);
        if (mine.length === 0) throw new Error("Request approval first.");
        grantId = (await api(`/api/authorization/decisions/${mine[0].id}/grant`, { audience: v.approval.audience })).id;
      }
      const done = await api(base(id, v.version, "/publish"), { environment, action, reason, grantId, replaces: c.active[environment] ?? null });
      await openOne(id);
      say(done.policyDraft ? `Made draft ${done.policyDraft.version} of policy ${done.policyDraft.key}. Approve and publish it in Policies.` : "Published.");
    };
    const requestApproval = (v) => async () => {
      const reason = await ask(`Request approval for version ${v.version}`,
        v.risk >= 4 ? "This one needs two approvers who did not write it." : "One approver who did not write it.", "Request");
      if (!reason) return;
      const { audience: _audience, ...asked } = v.approval;
      const decision = await api("/api/authorization/decisions", { idempotencyKey: crypto.randomUUID(), ...asked });
      await api(`/api/authorization/decisions/${decision.id}/approval`, { reason });
      say("Requested. Approvers decide it under Authorization; then publish to production here.");
    };
    const actions = (v) => h("div", { class: "actions" },
      button(v.state === "draft" ? "Edit" : "View", () => openVersion(c, v.version)),
      v.state === "submitted" && c.active.testing !== v.version ? button("To testing", publishTo(v, "testing", "publish")) : null,
      v.state === "submitted" && c.active.testing === v.version && c.active.staging !== v.version ? button("To staging", publishTo(v, "staging", "publish")) : null,
      v.state === "submitted" && c.active.staging === v.version && c.active.production !== v.version
        ? [button("Request approval", requestApproval(v)), button("To production", publishTo(v, "production", "publish"))] : null,
      v.state === "submitted" && c.active.production !== v.version
        && c.deployments.some((d) => d.version === v.version && d.environment === "production" && d.action !== "suspend")
        ? [button("Request approval", requestApproval(v)), button("Roll back to this", publishTo(v, "production", "rollback"))] : null,
      c.kind === "voice_agent" && v.state === "submitted" ? button("Run simulation", async () => {
        const r = await api(`/api/voice/agents/${id}/versions/${v.version}/evaluate`, {});
        out.replaceChildren(h("h3", null, `Version ${v.version}: ${r.passed ? "passed" : `${r.failed} of ${r.total} FAILED`}`),
          h("p", { class: "tag" }, r.fidelity),
          table(["Case", "Result", "What failed"], r.results.map((x) => [x.id, x.passed ? "passed" : h("strong", null, "FAILED"),
            x.failures.join("; ")]), "No cases ran."));
      }) : null,
      (c.kind === "workflow" || c.kind === "voice_agent") && c.active.production === v.version ? button("Suspend", async () => {
        const reason = await ask(c.kind === "workflow" ? "Suspend this workflow" : "Suspend this agent", c.kind === "workflow"
          ? "No new run can start. Runs already started continue." : "It stops speaking, including on calls in progress.", "Suspend");
        if (!reason) return;
        await api(base(id, v.version, "/suspend"), { reason });
        await openOne(id);
      }, { class: "danger" }) : null,
      v.state !== "draft" && !c.versions.some((x) => x.state === "draft") ? button("New draft from this", async () => {
        const made = await api(`/api/configurations/${id}/drafts`, { from: v.version, note: `from version ${v.version}` });
        await openVersion(await api(`/api/configurations/${id}`), made.version);
      }) : null,
      v.basedOn ? button(`Compare with ${v.basedOn}`, async () => {
        const { changes } = await api(base(id, v.version, `/diff?from=${v.basedOn}`));
        out.replaceChildren(h("h3", null, `Version ${v.version} against ${v.basedOn}`),
          table(["What", "Change", "Before", "After", ""], changes.map((x) => [x.what, x.kind, JSON.stringify(x.before ?? ""),
            JSON.stringify(x.after ?? ""), x.sensitive ? h("strong", null, "Affects control") : ""]), "Nothing differs."));
      }) : null);
    show(
      h("h2", null, c.title), h("p", { class: "tag" }, `${KIND[c.kind]} ${c.name}`),
      table(["Version", "State", "Note", "Risk", "Actions"], c.versions.map((v) => [String(v.version), v.state, v.note,
        v.risk ? { 2: "moderate", 3: "high", 4: "critical" }[v.risk] : "", actions(v)])),
      out,
      h("h3", null, "Deployments"),
      table(["When", "Environment", "What", "Version", "Who", "Why"], c.deployments.map((d) => [when(d.at), d.environment,
        d.action, String(d.version), who(d.actor), d.reason]), "Not deployed."),
      h("div", { class: "actions" }, button("All configurations", openConfiguration)));
  }

  // ---- one version -----------------------------------------------------------------------------------------------------------
  async function openVersion(c, version) {
    const v = await api(base(c.id, version));
    const draft = v.state === "draft";
    const content = clone(v.content);
    let revision = v.revision;
    const results = h("div", { role: "status", "aria-live": "polite" });
    const note = input({ maxlength: 500, value: v.note });
    const editor = c.kind === "workflow" ? canvas(content, draft) : c.kind === "sla_targets" ? targets(content, draft)
      : c.kind === "voice_policy" ? voiceSettings(content, draft) : c.kind === "voice_agent" ? document_(content, draft)
      : parameters(content, draft);
    const save = async () => {
      const saved = await api(base(c.id, version), { revision, content: editor.read(), note: note.value });
      revision = saved.revision;
    };
    const report = (r) => {
      editor.mark?.(r.findings);
      results.replaceChildren(h("h3", null, r.errors === 0 ? "No errors" : `${r.errors} to fix`),
        table(["", "Where", "What", "What to do"], r.findings.map((f) => [f.severity, f.node ?? f.field ?? "", f.message, f.remedy]), "Nothing found."));
    };
    show(
      h("h2", null, `${c.title}, version ${version}`), h("p", { class: "tag" }, draft ? "Draft" : `${v.state}: read only`),
      editor.node,
      draft ? field("Note about this change", note) : null,
      h("div", { class: "actions" },
        draft ? button("Save", async () => { await save(); say("Saved."); }, { class: "primary" }) : null,
        draft ? button("Save and check", async () => { await save(); report(await api(base(c.id, version, "/validate"), {})); }) : null,
        draft ? button("Submit", async () => {
          await save();
          const got = await api(base(c.id, version, "/submit"), { revision });
          if (got.submitted) await openOne(c.id); else report(got);
        }) : null,
        draft ? button("Discard draft", async () => {
          if (!window.confirm("Withdraw this draft? It stays in the history.")) return;
          await api(base(c.id, version, "/withdraw"), {});
          await openOne(c.id);
        }, { class: "danger" }) : null,
        button("Export", async () => {
          const file = await api(base(c.id, version, "/export"));
          results.replaceChildren(h("h3", null, "Export"), h("pre", { class: "document" }, JSON.stringify(file.content, null, 2)));
        }),
        button("Back", () => openOne(c.id))),
      results);
  }

  // ---- forms from the schema -------------------------------------------------------------------------------------------------
  function control(spec, value, onChange, enabled) {
    const attrs = enabled ? {} : { disabled: true };
    let el;
    const set = (v) => onChange(v === "" ? undefined : v);
    if (spec.type === "integer") el = input({ type: "number", min: spec.min, max: spec.max, value: value ?? "", ...attrs });
    else if (spec.type === "boolean") el = input({ type: "checkbox", checked: value === true, ...attrs });
    else if (spec.type === "choice") el = select(spec.choices.map((x) => [x, words(x)]), value, attrs);
    else if (spec.type === "reference") {
      const known = spec.source === "operations"
        ? schema.catalog.operations.map((o) => [o.operation, o.active ? o.operation : `${o.operation} (switched off)`])
        : schema.catalog[spec.source].map((x) => [x, x]);
      const missing = value && !known.some(([x]) => x === value) ? [[value, `${value} (not available)`]] : [];
      el = select([["", "Choose"], ...missing, ...known], value, attrs);
    } else if (spec.type === "list") {
      el = h("textarea", { rows: 3, ...attrs }, (value ?? []).join("\n"));
    } else el = input({ maxlength: spec.max, value: value ?? "", ...attrs });
    el.addEventListener("change", () => {
      if (spec.type === "boolean") onChange(el.checked);
      else if (spec.type === "integer") set(el.value === "" ? "" : Number(el.value));
      else if (spec.type === "list") onChange(el.value.split("\n").map((x) => x.trim()).filter(Boolean));
      else set(el.value);
    });
    return el;
  }
  const form = (fields, values, enabled, changed = () => {}) => h("div", null, ...Object.entries(fields).map(([name, spec]) =>
    field(name, control(spec, values[name], (x) => {
      if (x === undefined) delete values[name]; else values[name] = x;
      changed();
    }, enabled))));
  const defaults = (fields) => Object.fromEntries(Object.entries(fields).filter(([, s]) => s.default !== undefined).map(([k, s]) => [k, clone(s.default)]));

  function targets(content, enabled) {
    const node = h("div");
    const draw = () => node.replaceChildren(...content.targets.map((t, i) => h("fieldset", null, h("legend", null, `Target ${i + 1}`),
      form(schema.sla, t, enabled), enabled ? button("Remove", () => { content.targets.splice(i, 1); draw(); }) : null)),
      ...(enabled && content.targets.length < 4 ? [button("Add a target", () => {
        content.targets.push({ priority: content.targets.length + 1, firstResponseMinutes: 60, resolutionMinutes: 1440, ...defaults(schema.sla) });
        draw();
      })] : []));
    draw();
    return { node, read: () => content };
  }

  // an agent is edited as its document; the server checks every field
  function document_(content, enabled) {
    const area = h("textarea", { rows: 24, spellcheck: "false", "aria-label": "Agent definition (JSON)", ...(enabled ? {} : { disabled: true }) },
      JSON.stringify(content, null, 2));
    return { node: h("div", null, field("Agent definition (JSON)", area)), read: () => JSON.parse(area.value) };
  }

  function voiceSettings(content, enabled) {
    const off = enabled ? {} : { disabled: true };
    const text = (value) => input({ value: String(value), ...off });
    const yesNo = (value) => select([["false", "No"], ["true", "Yes"]], String(value), off);
    const fields = {
      inbound: yesNo(content.inbound), outbound: yesNo(content.outbound), timeZone: text(content.timeZone),
      from: text(content.callingHours.from), to: text(content.callingHours.to), defaultLanguage: text(content.defaultLanguage),
      fallbackLanguages: text(content.fallbackLanguages.join(", ")), retentionDays: text(content.retentionDays),
    };
    const labels = { inbound: "Answer incoming calls", outbound: "Place outgoing calls", timeZone: "Time zone",
      from: "Call from (hour)", to: "Call until (hour)", defaultLanguage: "Default language code",
      fallbackLanguages: "Fallback language codes, separated by commas", retentionDays: "Days to keep telephone numbers" };
    const node = h("div", null, h("p", { class: "tag" }, "Calls are never recorded. An operator also has to enable voice for this workspace."),
      ...Object.entries(fields).map(([name, control]) => field(labels[name], control)));
    const read = () => ({
      ...content, // settings this form does not show (destinations, forwarding, agent) are kept
      inbound: fields.inbound.value === "true", outbound: fields.outbound.value === "true", timeZone: fields.timeZone.value.trim(),
      callingHours: { from: Number(fields.from.value), to: Number(fields.to.value) }, defaultLanguage: fields.defaultLanguage.value.trim(),
      fallbackLanguages: fields.fallbackLanguages.value.split(",").map((l) => l.trim()).filter(Boolean),
      retentionDays: Number(fields.retentionDays.value),
    });
    return { node, read };
  }

  function parameters(content, enabled) {
    const node = h("div");
    const draw = () => {
      const chosen = select(Object.entries(schema.policyTemplates).map(([k, t]) => [k, t.label]), content.template, enabled ? {} : { disabled: true });
      chosen.addEventListener("change", () => {
        content.template = chosen.value;
        content.parameters = defaults(schema.policyTemplates[chosen.value].fields);
        draw();
      });
      node.replaceChildren(field("Policy template", chosen),
        h("p", { class: "tag" }, "Publishing makes a draft policy. Policies still tests, approves and publishes it."),
        form(schema.policyTemplates[content.template].fields, content.parameters, enabled));
    };
    draw();
    return { node, read: () => content };
  }

  // ---- the workflow canvas ----------------------------------------------------------------------------------------------------
  const W = 170, H = 56;
  function s(tag, attrs, ...children) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, val] of Object.entries(attrs || {})) el.setAttribute(k, val);
    el.append(...children);
    return el;
  }
  let clipboard = null;

  function canvas(flow, enabled) {
    const past = [], future = [];
    let selected = null, connecting = null, marks = new Map(), view = { x: 0, y: 0, k: 1 };
    const svg = s("svg", { class: "canvas", role: "group", "aria-label": "Workflow diagram", tabindex: "0" });
    const panel = h("div"), testing = h("div");
    const byId = (id) => flow.nodes.find((n) => n.id === id);
    const edge = (from, port) => flow.edges.find((e) => e.from === from && e.port === port);
    const remember = () => { past.push(JSON.stringify(flow)); if (past.length > 100) past.shift(); future.length = 0; };
    const restore = (from, to) => {
      if (from.length === 0) return;
      to.push(JSON.stringify(flow));
      Object.assign(flow, JSON.parse(from.pop()));
      if (!byId(selected)) selected = null;
      draw();
    };
    const change = (work) => { remember(); work(); draw(); };
    const connect = (from, port, to) => change(() => {
      flow.edges = flow.edges.filter((e) => !(e.from === from && e.port === port));
      if (to) flow.edges.push({ from, to, port });
    });
    const freshId = (type) => { let i = 1; while (byId(`${type}-${i}`)) i++; return `${type}-${i}`; };
    const add = (type, config, at) => change(() => {
      const id = freshId(type);
      const lowest = Math.max(0, ...flow.nodes.map((n) => n.y));
      flow.nodes.push({ id, type, x: at?.x ?? 40, y: at?.y ?? lowest + 90, config: config ?? defaults(schema.nodes[type].fields) });
      if (!byId(flow.start)) flow.start = id;
      selected = id;
    });
    const remove = () => selected && change(() => {
      flow.nodes = flow.nodes.filter((n) => n.id !== selected);
      flow.edges = flow.edges.filter((e) => e.from !== selected && e.to !== selected);
      if (flow.start === selected) flow.start = flow.nodes[0]?.id ?? "";
      for (const t of flow.tests) delete t.answers[selected];
      selected = null;
    });
    /** Columns by distance from the start, so connections read left to right. */
    const arrange = () => change(() => {
      const depth = new Map([[flow.start, 0]]);
      for (let pass = 0; pass < flow.nodes.length; pass++) {
        for (const e of flow.edges) if (depth.has(e.from)) depth.set(e.to, Math.min(flow.nodes.length, Math.max(depth.get(e.to) ?? 0, depth.get(e.from) + 1)));
      }
      const used = new Map();
      for (const n of flow.nodes) {
        const d = depth.get(n.id) ?? 0, row = used.get(d) ?? 0;
        used.set(d, row + 1);
        Object.assign(n, { x: 40 + d * (W + 50), y: 40 + row * (H + 40) });
      }
      view = { x: 0, y: 0, k: view.k };
    });

    const point = (event) => {
      const box = svg.getBoundingClientRect();
      return { x: (event.clientX - box.left) / view.k - view.x, y: (event.clientY - box.top) / view.k - view.y };
    };
    function drag(event, move, done) {
      const from = { x: event.clientX, y: event.clientY };
      const on = (e) => move((e.clientX - from.x) / view.k, (e.clientY - from.y) / view.k);
      const off = () => { removeEventListener("pointermove", on); removeEventListener("pointerup", off); done?.(); };
      addEventListener("pointermove", on);
      addEventListener("pointerup", off);
    }
    svg.addEventListener("pointerdown", (event) => {
      if (event.target !== svg) return;
      const start = { ...view };
      drag(event, (dx, dy) => { view.x = start.x + dx; view.y = start.y + dy; paint(); });
    });
    svg.addEventListener("wheel", (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      view.k = Math.min(2, Math.max(0.4, view.k * (event.deltaY < 0 ? 1.1 : 0.9)));
      paint();
    }, { passive: false });
    svg.addEventListener("keydown", (event) => {
      const key = event.key.toLowerCase(), ctrl = event.ctrlKey || event.metaKey;
      const n = byId(selected);
      const arrows = { arrowleft: [-20, 0], arrowright: [20, 0], arrowup: [0, -20], arrowdown: [0, 20] };
      if (ctrl && key === "z") restore(past, future);
      else if (ctrl && key === "y") restore(future, past);
      else if (ctrl && key === "c" && n) clipboard = clone(n);
      else if (ctrl && key === "v" && clipboard && enabled) add(clipboard.type, clone(clipboard.config), { x: clipboard.x + 30, y: clipboard.y + 30 });
      else if ((key === "delete" || key === "backspace") && enabled) remove();
      else if (key === "escape") { connecting = null; draw(); }
      else if (arrows[key] && n && enabled) { remember(); n.x += arrows[key][0]; n.y += arrows[key][1]; paint(); }
      else return;
      event.preventDefault();
    });

    function pick(id) {
      if (connecting) {
        const { from, port } = connecting;
        connecting = null;
        if (from !== id) return connect(from, port, id);
      }
      selected = id;
      draw();
    }

    function paint() {
      const focused = document.activeElement?.getAttribute?.("data-node");
      const layer = s("g", { transform: `scale(${view.k}) translate(${view.x} ${view.y})` });
      for (const e of flow.edges) {
        const a = byId(e.from), b = byId(e.to);
        if (!a || !b) continue;
        const y1 = a.y + (e.port === "next" ? H / 2 : H - 8), x1 = a.x + W, mid = (x1 + b.x) / 2;
        layer.append(s("path", { class: `wire ${e.port}`, d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${b.y + H / 2}, ${b.x} ${b.y + H / 2}` }));
        if (e.port !== "next") layer.append(s("text", { class: "port", x: x1 + 6, y: y1 + 14 }, e.port));
      }
      for (const n of flow.nodes) {
        const type = schema.nodes[n.type];
        const problem = marks.get(n.id);
        const links = flow.edges.filter((e) => e.from === n.id).map((e) => `${e.port} goes to ${e.to}`).join(", ");
        const g = s("g", { class: `node ${n.id === selected ? "selected" : ""} ${problem ?? ""}`, transform: `translate(${n.x} ${n.y})`,
          tabindex: "0", role: "button", "data-node": n.id,
          "aria-label": `${type?.label ?? n.type} ${n.id}${n.id === flow.start ? ", first step" : ""}${links ? `, ${links}` : ""}${problem ? `, has an ${problem}` : ""}` },
          s("rect", { width: W, height: H, rx: 6 }),
          s("text", { x: 10, y: 22 }, `${n.id === flow.start ? "▶ " : ""}${type?.label ?? n.type}`),
          s("text", { x: 10, y: 42, class: "port" }, `${n.id}${problem ? (problem === "error" ? "  ✕" : "  !") : ""}`));
        g.addEventListener("pointerdown", (event) => {
          event.stopPropagation();
          const start = { x: n.x, y: n.y };
          let moved = false;
          drag(event, (dx, dy) => {
            if (!enabled || (!moved && Math.abs(dx) + Math.abs(dy) < 4)) return;
            if (!moved) remember();
            moved = true;
            Object.assign(n, { x: Math.round(start.x + dx), y: Math.round(start.y + dy) });
            paint();
          }, () => { if (!moved) pick(n.id); });
        });
        g.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(n.id); } });
        layer.append(g);
      }
      svg.replaceChildren(layer);
      if (focused) svg.querySelector(`[data-node="${focused}"]`)?.focus();
    }

    function inspect() {
      const n = byId(selected);
      if (!n) return panel.replaceChildren(h("p", { class: "tag" }, connecting ? "Choose the step to connect to." : "Choose a step to see its settings."));
      const type = schema.nodes[n.type];
      const others = [["", "Not connected"], ...flow.nodes.filter((x) => x.id !== n.id).map((x) => [x.id, `${schema.nodes[x.type]?.label ?? x.type} ${x.id}`])];
      panel.replaceChildren(h("h3", null, `${type?.label ?? n.type} ${n.id}`), h("p", { class: "tag" }, `Carried out by: ${type?.executedBy ?? "nothing"}`),
        form(type?.fields ?? {}, n.config, enabled, remember),
        ...(type?.ports ?? []).map((p) => {
          const target = select(others, edge(n.id, p.name)?.to ?? "", enabled ? {} : { disabled: true });
          target.addEventListener("change", () => connect(n.id, p.name, target.value));
          return h("div", { class: "actions" }, field(p.name === "next" ? "Then go to" : `If ${p.name} go to`, target),
            enabled ? button("Draw it", () => { connecting = { from: n.id, port: p.name }; say("Choose the step to connect to, or press Escape."); }) : null);
        }),
        enabled ? h("div", { class: "actions" },
          button("Start here", () => change(() => { flow.start = n.id; })),
          button("Copy", () => { clipboard = clone(n); say("Copied."); }),
          button("Delete step", () => remove(), { class: "danger" })) : null);
    }

    function tests() {
      testing.replaceChildren(h("h3", null, "Tests and simulation"),
        h("p", { class: "tag" }, "Say what each step answers. Nothing is sent, started or recorded."),
        ...flow.tests.map((t) => h("fieldset", null, h("legend", null, t.id),
          ...flow.nodes.filter((n) => schema.answers[n.type]?.length > 1).map((n) => {
            const answer = select(schema.answers[n.type].map((a) => [a, a]), t.answers[n.id] ?? schema.answers[n.type][0], enabled ? {} : { disabled: true });
            answer.addEventListener("change", () => change(() => { t.answers[n.id] = answer.value; }));
            return field(n.id, answer);
          }),
          (() => {
            const expect = select([["succeeded", "succeeds"], ["failed", "fails"], ["needs_attention", "needs a person"]], t.expect, enabled ? {} : { disabled: true });
            expect.addEventListener("change", () => change(() => { t.expect = expect.value; }));
            return field("Expected: the run", expect);
          })(),
          enabled ? button("Remove test", () => change(() => { flow.tests = flow.tests.filter((x) => x !== t); })) : null)),
        enabled ? button("Add a test", () => change(() => {
          let i = 1;
          while (flow.tests.some((t) => t.id === `test-${i}`)) i++;
          flow.tests.push({ id: `test-${i}`, answers: {}, expect: "succeeded" });
        })) : null);
    }
    const draw = () => { paint(); inspect(); tests(); };

    const search = input({ type: "search", "aria-label": "Find a step", placeholder: "Find a step" });
    search.addEventListener("change", () => {
      const q = search.value.trim().toLowerCase();
      const found = q && flow.nodes.find((n) => n.id.includes(q) || JSON.stringify(n.config).toLowerCase().includes(q));
      if (!found) return say("No step matches.");
      Object.assign(view, { x: 40 - found.x, y: 40 - found.y });
      pick(found.id);
    });
    const zoom = (factor) => () => { view.k = Math.min(2, Math.max(0.4, view.k * factor)); paint(); };
    draw();
    return {
      node: h("div", null,
        enabled ? h("div", { class: "actions", role: "toolbar", "aria-label": "Add a step" },
          ...Object.entries(schema.nodes).map(([type, t]) => button(t.label, () => add(type)))) : null,
        h("div", { class: "actions", role: "toolbar", "aria-label": "Diagram" }, search,
          button("Zoom in", zoom(1.2)), button("Zoom out", zoom(1 / 1.2)),
          enabled ? [button("Undo", () => restore(past, future)), button("Redo", () => restore(future, past)), button("Arrange", arrange)] : null),
        svg, panel, testing),
      read: () => flow,
      mark: (findings) => {
        marks = new Map();
        for (const f of findings) if (f.node && marks.get(f.node) !== "error") marks.set(f.node, f.severity);
        paint();
      },
    };
  }

  $("show-configuration").addEventListener("click", run(openConfiguration));
})();
