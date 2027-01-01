"use strict";
// One-series charts in SVG: a line over time, or bars across groups, with the same figures in a table beside them. Colour is
// set by attribute because the page allows no inline style. Hovering a mark shows its value.
(() => {
  const NS = "http://www.w3.org/2000/svg";
  const INK = "#17232d", QUIET = "#566573", GRID = "#cfd6dc", SERIES = "#2a78d6";
  const el = (name, attrs, ...children) => {
    const node = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    node.append(...children);
    return node;
  };
  const words = (x, y, text, attrs = {}) => el("text", { x, y, fill: QUIET, "font-size": 11, ...attrs }, String(text));
  const tip = (text) => el("title", {}, text);
  const nice = (max) => {
    if (max <= 0) return 1;
    const step = 10 ** Math.floor(Math.log10(max));
    return [1, 2, 5, 10].map((m) => m * step).find((v) => v >= max);
  };

  /** points: [{label, value|null, low?, high?, forecast?}] in time order. A missing value leaves a gap, never a zero. */
  function line(points, title, show) {
    const W = 720, H = 240, L = 56, R = 12, T = 12, B = 28;
    const top = nice(Math.max(...points.map((p) => p.high ?? p.value ?? 0)));
    const x = (i) => L + (points.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
    const y = (v) => H - B - (v / top) * (H - T - B);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", role: "img", "aria-label": title });
    for (const v of [0, top / 2, top]) {
      svg.append(el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: GRID, "stroke-width": 1 }), words(L - 6, y(v) + 4, show(v), { "text-anchor": "end" }));
    }
    const band = points.map((p, i) => [p, i]).filter(([p]) => p.high !== undefined);
    if (band.length > 1) {
      svg.append(el("polygon", { fill: SERIES, "fill-opacity": 0.14, points: [...band.map(([p, i]) => `${x(i)},${y(p.high)}`),
        ...band.reverse().map(([p, i]) => `${x(i)},${y(p.low)}`)].join(" ") }));
    }
    let previous = null;
    points.forEach((p, i) => {
      if (p.value === null) { previous = null; return; }
      if (previous !== null) {
        svg.append(el("line", { x1: x(previous.i), y1: y(previous.value), x2: x(i), y2: y(p.value), stroke: SERIES, "stroke-width": 2,
          ...(p.forecast ? { "stroke-dasharray": "5 4" } : {}) }));
      }
      previous = { i, value: p.value };
      svg.append(el("circle", { cx: x(i), cy: y(p.value), r: 4, fill: p.forecast ? "#fff" : SERIES, stroke: SERIES, "stroke-width": 2 }),
        el("circle", { cx: x(i), cy: y(p.value), r: 10, fill: "transparent" },
          tip(`${p.label}: ${show(p.value)}${p.high === undefined ? "" : ` (likely ${show(p.low)} to ${show(p.high)})`}`)));
    });
    svg.append(words(L, H - 8, points[0].label), words(W - R, H - 8, points.at(-1).label, { "text-anchor": "end" }));
    return svg;
  }

  function bars(points, title, show) {
    const W = 720, ROW = 26, L = 180, R = 90;
    const top = Math.max(...points.map((p) => p.value ?? 0)) || 1;
    const svg = el("svg", { viewBox: `0 0 ${W} ${points.length * ROW + 4}`, width: "100%", role: "img", "aria-label": title });
    points.forEach((p, i) => {
      const y = i * ROW + 4, w = p.value === null ? 0 : (p.value / top) * (W - L - R);
      // square at the baseline, rounded at the data end
      const bar = w < 4 ? el("rect", { x: L, y: y + 3, width: w, height: 16, fill: SERIES })
        : el("path", { fill: SERIES, d: `M${L},${y + 3}h${w - 4}q4,0 4,4v8q0,4 -4,4h-${w - 4}z` });
      bar.append(tip(`${p.label}: ${show(p.value)}`));
      svg.append(words(L - 8, y + 15, p.label.length > 26 ? `${p.label.slice(0, 25)}…` : p.label, { "text-anchor": "end", fill: INK }),
        bar, words(L + w + 6, y + 15, show(p.value)));
    });
    return svg;
  }

  window.analyticsCharts = { line, bars };
})();
