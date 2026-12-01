/** Generate diagram modules: topographic contours, symbols, construction lines, axes, data box, marks. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const { S } = G;
  const txt = (s, o) => (G.textStrokes ? G.textStrokes(s, o) : []);

  G.register({
    id: "topo",
    name: "Topographic contours",
    group: "Diagram",
    about: "Height lines of a noise landscape. Every fifth line is an index line on Main, with heights written on it.",
    params: [
      { key: "levels", label: "Lines", type: "int", min: 2, max: 60, def: 18 },
      { key: "scale", label: "Hill size", type: "num", min: 2, max: 80, step: 0.5, def: 14, unit: "mm" },
      { key: "octaves", label: "Roughness", type: "int", min: 1, max: 6, def: 3 },
      { key: "index", label: "Index every", type: "int", min: 0, max: 10, def: 5, hint: "0 = no index lines" },
      { key: "labels", label: "Height labels", type: "bool", def: true },
      { key: "dashMinor", label: "Dash the minor lines", type: "bool", def: false },
      { key: "res", label: "Detail", type: "num", min: 0.08, max: 0.8, step: 0.01, def: 0.2, unit: "mm" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const sc = Math.max(1, P.scale);
      const f = (x, y) => ctx.noise.fbm(x / sc, y / sc, ctx.time * 0.5, P.octaves);
      const L = Math.max(2, P.levels | 0);
      const out = [];
      for (let i = 0; i < L; i += 1) {
        const lv = -0.55 + (1.1 * (i + 0.5)) / L;
        const isIndex = P.index > 0 && i % P.index === 0;
        const lines = G.contours(f, r, Math.max(0.08, P.res), [lv], isIndex ? "main" : "detail");
        for (const s of lines) {
          if (!isIndex && P.dashMinor) out.push(...G.dashPts(s.pts, 0.8, 0.4).map((p) => S(p, "detail")));
          else out.push(s);
          if (isIndex && P.labels && s.pts.length > 20 && G.polyLen(s.pts) > 8) {
            const j = Math.floor(s.pts.length / 2);
            const [x, y] = s.pts[j];
            const [nx, ny] = s.pts[Math.min(s.pts.length - 1, j + 2)];
            const ang = (Math.atan2(ny - y, nx - x) * 180) / Math.PI;
            const a = ang > 90 || ang < -90 ? ang + 180 : ang;
            out.push(...txt(String(Math.round((lv + 0.6) * 1000)), { x, y, size: 0.6, align: "center", valign: "middle", angle: a, font: "mono", role: "text" }));
          }
        }
      }
      return out;
    },
  });

  const GLYPHS = ["cx", "half", "plus", "cross", "tri", "ring", "dot", "square", "star", "target", "arrow", "moon"];
  function glyphS(kind, x, y, s, rng) {
    const out = [];
    const h = s / 2;
    switch (kind) {
      case "cx":
        out.push(G.circleS(x, y, h, "main", 20), G.lineS(x - h * 0.7, y - h * 0.7, x + h * 0.7, y + h * 0.7, "main"), G.lineS(x - h * 0.7, y + h * 0.7, x + h * 0.7, y - h * 0.7, "main"));
        break;
      case "half": {
        out.push(G.circleS(x, y, h, "main", 20));
        const a = rng.float(0, G.TAU);
        const halfPoly = G.arcPts(x, y, h, a, a + Math.PI, 16);
        halfPoly.push(halfPoly[0]);
        out.push(...G.hatch([halfPoly], 0.1, a, "accent"));
        break;
      }
      case "plus":
        out.push(G.lineS(x - h, y, x + h, y, "main"), G.lineS(x, y - h, x, y + h, "main"));
        break;
      case "cross":
        out.push(G.lineS(x - h, y - h, x + h, y + h, "main"), G.lineS(x - h, y + h, x + h, y - h, "main"));
        break;
      case "tri":
        out.push(S(G.ngonPts(x, y, h, 3, -Math.PI / 2), "main", true));
        break;
      case "ring":
        out.push(G.circleS(x, y, h, "main", 20), G.circleS(x, y, h * 0.5, "detail", 14));
        break;
      case "dot":
        out.push(G.circleS(x, y, h * 0.35, "main", 10), ...G.hatch([G.circlePts(x, y, h * 0.35, 10)], 0.1, 0, "accent"));
        break;
      case "square":
        out.push(S(G.rectPts(x - h, y - h, s, s), "main", true));
        break;
      case "star": {
        const pts = [];
        for (let i = 0; i <= 10; i += 1) {
          const a = -Math.PI / 2 + (Math.PI * i) / 5;
          const rr = i % 2 ? h * 0.42 : h;
          pts.push([x + rr * Math.cos(a), y + rr * Math.sin(a)]);
        }
        out.push(S(pts, "main", true));
        break;
      }
      case "target":
        out.push(G.circleS(x, y, h, "main", 20), G.lineS(x - h * 1.4, y, x - h * 0.4, y, "main"), G.lineS(x + h * 0.4, y, x + h * 1.4, y, "main"), G.lineS(x, y - h * 1.4, x, y - h * 0.4, "main"), G.lineS(x, y + h * 0.4, x, y + h * 1.4, "main"));
        break;
      case "arrow": {
        const a = rng.float(0, G.TAU);
        out.push(...G.arrowS(x - Math.cos(a) * h, y - Math.sin(a) * h, x + Math.cos(a) * h, y + Math.sin(a) * h, h * 0.6, "main"));
        break;
      }
      case "moon": {
        const a = rng.float(0, G.TAU);
        const outer = G.circlePts(x, y, h, 24);
        const inner = G.circlePts(x + Math.cos(a) * h * 0.45, y + Math.sin(a) * h * 0.45, h * 0.85, 24);
        out.push(S(outer, "main", true), ...G.clipPolys(G.hatch([outer], 0.1, a, "accent"), [inner], false));
        break;
      }
      default:
        break;
    }
    return out;
  }
  G.glyphS = glyphS;

  G.register({
    id: "glyphs",
    name: "Symbol scatter",
    group: "Diagram",
    about: "Diagram symbols scattered across the window: circled crosses, half-filled circles, targets, moons. Optional threads join neighbours.",
    params: [
      { key: "count", label: "Symbols", type: "int", min: 1, max: 300, def: 26 },
      { key: "minS", label: "Smallest", type: "num", min: 0.3, max: 6, step: 0.05, def: 0.8, unit: "mm" },
      { key: "maxS", label: "Largest", type: "num", min: 0.3, max: 10, step: 0.05, def: 2.2, unit: "mm" },
      { key: "kinds", label: "Symbols", type: "text", def: "cx half plus ring dot target moon tri", hint: `Any of: ${GLYPHS.join(" ")}` },
      { key: "spacing", label: "Keep apart", type: "num", min: 0, max: 1.5, step: 0.05, def: 0.6, hint: "In symbol sizes" },
      { key: "threads", label: "Threads to neighbours", type: "int", min: 0, max: 4, def: 1 },
      { key: "dashed", label: "Dashed threads", type: "bool", def: true },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const kinds = String(P.kinds || "").split(/[\s,]+/).filter((k) => GLYPHS.includes(k));
      const pool = kinds.length ? kinds : GLYPHS;
      const pts = [];
      for (let t = 0; t < P.count * 40 && pts.length < P.count; t += 1) {
        const s = rng.float(Math.min(P.minS, P.maxS), Math.max(P.minS, P.maxS));
        const x = rng.float(r.x + s, r.x + r.w - s);
        const y = rng.float(r.y + s, r.y + r.h - s);
        if (pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < (p[2] + s) * 0.5 * (1 + P.spacing))) continue;
        pts.push([x, y, s]);
      }
      const out = [];
      if (P.threads > 0) {
        const seen = new Set();
        pts.forEach((p, i) => {
          const near = pts
            .map((q, j) => [Math.hypot(q[0] - p[0], q[1] - p[1]), j])
            .filter(([, j]) => j !== i)
            .sort((a, b) => a[0] - b[0])
            .slice(0, P.threads);
          for (const [, j] of near) {
            const key = i < j ? `${i}-${j}` : `${j}-${i}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const q = pts[j];
            const line = [[p[0], p[1]], [q[0], q[1]]];
            if (P.dashed) out.push(...G.dashPts(line, 0.35, 0.3).map((d) => S(d, "grid")));
            else out.push(S(line, "grid"));
          }
        });
        // Threads stop at the symbols.
        const discs = pts.map(([x, y, s]) => G.circlePts(x, y, s * 0.55, 16));
        const kept = G.clipPolys(out.splice(0), discs, false);
        out.push(...kept);
      }
      for (const [x, y, s] of pts) out.push(...glyphS(rng.pick(pool), x, y, s, rng));
      return out;
    },
  });

  G.register({
    id: "construction",
    name: "Construction lines",
    group: "Diagram",
    about: "Compass-and-ruler geometry through a few points: long lines, circles, bisectors and marked points.",
    params: [
      { key: "points", label: "Points", type: "int", min: 2, max: 20, def: 6 },
      { key: "lines", label: "Lines", type: "int", min: 0, max: 40, def: 7 },
      { key: "circles", label: "Circles", type: "int", min: 0, max: 30, def: 4 },
      { key: "bisect", label: "Bisectors", type: "int", min: 0, max: 10, def: 2 },
      { key: "dashed", label: "Dashed share", type: "num", min: 0, max: 1, step: 0.01, def: 0.35 },
      { key: "labels", label: "Letter the points", type: "bool", def: true },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const pts = [];
      for (let i = 0; i < P.points; i += 1) pts.push([rng.float(r.x + r.w * 0.1, r.x + r.w * 0.9), rng.float(r.y + r.h * 0.1, r.y + r.h * 0.9)]);
      const R = Math.hypot(r.w, r.h);
      const out = [];
      const style = (line, role) => (rng.chance(P.dashed) ? G.dashPts(line, 0.6, 0.35).map((d) => S(d, role)) : [S(line, role)]);
      for (let i = 0; i < P.lines; i += 1) {
        const a = rng.pick(pts);
        let b = rng.pick(pts);
        if (a === b) b = pts[(pts.indexOf(a) + 1) % pts.length];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const d = Math.hypot(dx, dy) || 1;
        out.push(...style([[a[0] - (dx / d) * R, a[1] - (dy / d) * R], [a[0] + (dx / d) * R, a[1] + (dy / d) * R]], "detail"));
      }
      for (let i = 0; i < P.circles; i += 1) {
        const a = rng.pick(pts);
        const b = rng.pick(pts);
        const rr = Math.hypot(b[0] - a[0], b[1] - a[1]) || rng.float(2, 8);
        if (rng.chance(0.5)) out.push(...style(G.circlePts(a[0], a[1], rr, 120), "main"));
        else {
          const a0 = rng.float(0, G.TAU);
          out.push(S(G.arcPts(a[0], a[1], rr, a0, a0 + rng.float(0.4, 2.2)), "main"));
        }
      }
      for (let i = 0; i < P.bisect; i += 1) {
        const a = rng.pick(pts);
        const b = pts[(pts.indexOf(a) + 1) % pts.length];
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const d = Math.hypot(dx, dy) || 1;
        out.push(G.lineS(mx + (dy / d) * R, my - (dx / d) * R, mx - (dy / d) * R, my + (dx / d) * R, "detail"));
        const rr = d * 0.6;
        out.push(S(G.arcPts(a[0], a[1], rr, Math.atan2(dy, dx) - 0.5, Math.atan2(dy, dx) + 0.5), "accent"), S(G.arcPts(b[0], b[1], rr, Math.atan2(-dy, -dx) - 0.5, Math.atan2(-dy, -dx) + 0.5), "accent"));
      }
      pts.forEach(([x, y], i) => {
        out.push(G.circleS(x, y, 0.25, "accent", 10));
        if (P.labels) out.push(...txt(String.fromCharCode(65 + (i % 26)), { x: x + 0.5, y: y - 0.5, size: 0.8, valign: "bottom", font: "mono", role: "text" }));
      });
      return out;
    },
  });

  const CURVES = [["sin", "Sine"], ["damped", "Damped wave"], ["gauss", "Bell curves"], ["walk", "Random walk"], ["spectrum", "Spectrum bars"], ["scatter", "Scatter points"], ["none", "Axes only"]];

  G.register({
    id: "axes",
    name: "Axes and plot",
    group: "Diagram",
    about: "Plot axes with ticks, numbers and a grid, and a curve on them. Motion slides the curve along.",
    params: [
      { key: "curve", label: "Plot", type: "select", def: "damped", options: CURVES },
      { key: "margin", label: "Margin", type: "num", min: 0, max: 10, step: 0.1, def: 3, unit: "mm" },
      { key: "ticks", label: "Ticks", type: "int", min: 0, max: 40, def: 10 },
      { key: "minor", label: "Minor ticks", type: "int", min: 0, max: 9, def: 4 },
      { key: "grid", label: "Grid", type: "select", def: "dotted", options: [["none", "None"], ["lines", "Lines"], ["dotted", "Dotted"]] },
      { key: "numbers", label: "Numbers", type: "bool", def: true },
      { key: "xLabel", label: "X title", type: "text", def: "t (s)" },
      { key: "yLabel", label: "Y title", type: "text", def: "A" },
      { key: "freq", label: "Frequency", type: "num", min: 0.2, max: 20, step: 0.05, def: 3 },
      { key: "series", label: "Curves", type: "int", min: 1, max: 6, def: 2 },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const m = P.margin;
      const x0 = r.x + m + 1.5;
      const y1 = r.y + r.h - m - 1.2;
      const x1 = r.x + r.w - m;
      const y0 = r.y + m;
      const w = x1 - x0;
      const h = y1 - y0;
      const out = [...G.arrowS(x0, y1, x1, y1, 0.6, "main"), ...G.arrowS(x0, y1, x0, y0, 0.6, "main")];
      const T = Math.max(0, P.ticks | 0);
      for (let i = 0; i <= T; i += 1) {
        const x = x0 + (w * 0.95 * i) / Math.max(1, T);
        const y = y1 - (h * 0.95 * i) / Math.max(1, T);
        out.push(G.lineS(x, y1, x, y1 + 0.6, "grid"), G.lineS(x0 - 0.6, y, x0, y, "grid"));
        if (i < T) {
          for (let j = 1; j <= P.minor; j += 1) {
            const xm = x + ((w * 0.95) / T) * (j / (P.minor + 1));
            const ym = y - ((h * 0.95) / T) * (j / (P.minor + 1));
            out.push(G.lineS(xm, y1, xm, y1 + 0.3, "grid"), G.lineS(x0 - 0.3, ym, x0, ym, "grid"));
          }
        }
        if (P.grid !== "none" && i > 0) {
          const v = [[x, y1], [x, y0]];
          const hz = [[x0, y], [x1, y]];
          if (P.grid === "dotted") out.push(...G.dotsAlong(v, 0.7, 0.04, "grid"), ...G.dotsAlong(hz, 0.7, 0.04, "grid"));
          else out.push(S(v, "grid"), S(hz, "grid"));
        }
        if (P.numbers && T && i % Math.max(1, Math.round(T / 5)) === 0) {
          out.push(...txt(String(i), { x, y: y1 + 0.9, size: 0.6, align: "center", font: "mono", role: "text" }));
          if (i) out.push(...txt(String(i / T).replace(/^0/, ""), { x: x0 - 0.9, y, size: 0.6, align: "right", valign: "middle", font: "mono", role: "text" }));
        }
      }
      if (P.xLabel) out.push(...txt(P.xLabel, { x: x1, y: y1 - 0.8, size: 0.8, align: "right", valign: "bottom", font: "mono", role: "text" }));
      if (P.yLabel) out.push(...txt(P.yLabel, { x: x0 + 0.8, y: y0, size: 0.8, font: "mono", role: "text" }));
      const N = 200;
      const sh = ctx.time;
      for (let s = 0; s < Math.max(1, P.series | 0); s += 1) {
        const sr = rng.fork(`s${s}`);
        const ph = sr.float(0, G.TAU);
        const amp = sr.float(0.4, 0.9);
        const role = s ? "detail" : "accent";
        const fy = (u) => {
          const uu = u + sh;
          switch (P.curve) {
            case "sin":
              return 0.5 + 0.4 * amp * Math.sin(uu * P.freq * G.TAU + ph);
            case "damped":
              return 0.5 + 0.45 * amp * Math.exp(-u * 2.2) * Math.cos(uu * P.freq * G.TAU + ph);
            case "gauss":
              return 0.08 + amp * 0.85 * Math.exp(-(((u - sr.float(0.2, 0.8) - sh * 0.3) / 0.12) ** 2) * (1 + s * 0.3));
            default:
              return 0.5 + 0.45 * ctx.noise.fbm(uu * P.freq, s * 3.1, 0, 3);
          }
        };
        if (P.curve === "none") break;
        if (P.curve === "spectrum") {
          const bars = 24;
          for (let i = 0; i < bars; i += 1) {
            const v = Math.abs(ctx.noise.fbm(i * 0.3 + s * 5, sh * 2, 0, 2)) * 1.8 * amp;
            const bx = x0 + 0.5 + (w * 0.9 * i) / bars;
            out.push(...G.hatch([G.rectPts(bx, y1 - h * 0.9 * v, (w * 0.9) / bars - 0.25, h * 0.9 * v)], 0.15, 0, role), S(G.rectPts(bx, y1 - h * 0.9 * v, (w * 0.9) / bars - 0.25, h * 0.9 * v), "main", true));
          }
          break;
        }
        if (P.curve === "scatter") {
          for (let i = 0; i < 40; i += 1) {
            const u = sr.next();
            const v = 0.15 + 0.7 * u + sr.gauss(0, 0.08);
            out.push(...G.glyphS(s % 2 ? "plus" : "ring", x0 + u * w * 0.95, y1 - v * h * 0.95, 0.6, sr));
          }
          continue;
        }
        const pts = [];
        for (let i = 0; i <= N; i += 1) {
          const u = i / N;
          pts.push([x0 + u * w * 0.95, y1 - G.clamp(fy(u), 0, 1) * h * 0.95]);
        }
        out.push(S(pts, role));
      }
      return out;
    },
  });

  G.register({
    id: "databox",
    name: "Data box",
    group: "Diagram",
    about: "A small readout panel: title, numbers that change with the slide, a waveform and bars.",
    params: [
      { key: "title", label: "Title", type: "text", def: "pattern probe" },
      { key: "anchor", label: "Place", type: "select", def: "tl", options: [["tl", "Top left"], ["tr", "Top right"], ["bl", "Bottom left"], ["br", "Bottom right"], ["c", "Centre"]] },
      { key: "w", label: "Width", type: "num", min: 4, max: 34, step: 0.5, def: 11, unit: "mm" },
      { key: "h", label: "Height", type: "num", min: 3, max: 22, step: 0.5, def: 7, unit: "mm" },
      { key: "wave", label: "Waveform", type: "bool", def: true },
      { key: "bars", label: "Bars", type: "int", min: 0, max: 24, def: 8 },
      { key: "rows", label: "Number rows", type: "int", min: 0, max: 5, def: 2 },
      { key: "margin", label: "Margin", type: "num", min: 0, max: 8, step: 0.1, def: 1, unit: "mm" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const w = Math.min(P.w, r.w);
      const h = Math.min(P.h, r.h);
      const a = P.anchor;
      const x = a === "c" ? r.x + (r.w - w) / 2 : a.includes("l") ? r.x + P.margin : r.x + r.w - w - P.margin;
      const y = a === "c" ? r.y + (r.h - h) / 2 : a.startsWith("t") ? r.y + P.margin : r.y + r.h - h - P.margin;
      const out = [S(G.rectPts(x, y, w, h), "grid", true)];
      let cy = y + 0.6;
      if (P.title) {
        out.push(...txt(G.textTokens ? G.textTokens(P.title, ctx) : P.title, { x: x + 0.6, y: cy, size: 0.75, font: "mono", role: "text" }));
        cy += 1.5;
      }
      for (let i = 0; i < (P.rows | 0); i += 1) {
        const vals = [`${rng.int(10, 999)}${rng.pick(["mb", "kt", "Hz", "nm", "°"])}`, `Δ${(rng.float(-9, 9) + ctx.t * 3).toFixed(1)}`];
        out.push(...txt(vals.join("  "), { x: x + 0.6, y: cy, size: 0.6, font: "mono", role: "text" }));
        cy += 1.2;
      }
      const rest = y + h - cy - 0.5;
      if (P.wave && rest > 1) {
        const pts = [];
        const mid = cy + rest * (P.bars ? 0.3 : 0.5);
        const amp = rest * (P.bars ? 0.25 : 0.4);
        for (let i = 0; i <= 80; i += 1) {
          const u = i / 80;
          pts.push([x + 0.6 + u * (w - 1.2), mid + amp * ctx.noise.fbm(u * 9 + ctx.time * 3, 0.3, 0, 3) * 2]);
        }
        out.push(S(pts, "text"));
      }
      if (P.bars > 0 && rest > 1) {
        const bw = (w - 1.2) / P.bars;
        for (let i = 0; i < P.bars; i += 1) {
          const v = (0.2 + 0.8 * Math.abs(ctx.noise.n3(i * 0.7, ctx.time * 2, 1.3))) * rest * 0.45;
          const bx = x + 0.6 + i * bw;
          out.push(S(G.rectPts(bx, y + h - 0.5 - v, bw * 0.7, v), "text", true));
        }
      }
      return out;
    },
  });

  G.register({
    id: "marks",
    name: "Plate marks",
    group: "Diagram",
    collage: false,
    about: "Registration crosses, corner crop marks, a scale bar and a plate number, like a printed figure.",
    params: [
      { key: "corners", label: "Corner marks", type: "bool", def: true },
      { key: "reg", label: "Registration targets", type: "int", min: 0, max: 4, def: 2 },
      { key: "scale", label: "Scale bar", type: "num", min: 0, max: 20, step: 0.5, def: 5, unit: "mm", hint: "0 = none", drift: false },
      { key: "plate", label: "Plate text", type: "text", def: "PL. {c}" },
      { key: "inset", label: "Inset", type: "num", min: 0, max: 6, step: 0.1, def: 0.8, unit: "mm" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const d = P.inset;
      const out = [];
      const L = 1.4;
      if (P.corners) {
        for (const [cx, cy, sx, sy] of [[r.x + d, r.y + d, 1, 1], [r.x + r.w - d, r.y + d, -1, 1], [r.x + d, r.y + r.h - d, 1, -1], [r.x + r.w - d, r.y + r.h - d, -1, -1]]) {
          out.push(S([[cx + sx * L, cy], [cx, cy], [cx, cy + sy * L]], "grid"));
        }
      }
      const spots = [[r.x + r.w / 2, r.y + d + 1], [r.x + r.w / 2, r.y + r.h - d - 1], [r.x + d + 1, r.y + r.h / 2], [r.x + r.w - d - 1, r.y + r.h / 2]];
      for (let i = 0; i < (P.reg | 0); i += 1) out.push(...G.glyphS("target", spots[i][0], spots[i][1], 1.2, ctx.rng));
      const bar = Math.round(P.scale * 2) / 2;
      if (bar > 0) {
        P = { ...P, scale: bar };
        const x = r.x + r.w - d - 2 - P.scale;
        const y = r.y + r.h - d - 2.2;
        out.push(G.lineS(x, y, x + P.scale, y, "grid"), G.lineS(x, y - 0.4, x, y + 0.4, "grid"), G.lineS(x + P.scale, y - 0.4, x + P.scale, y + 0.4, "grid"), G.lineS(x + P.scale / 2, y - 0.25, x + P.scale / 2, y + 0.25, "grid"));
        out.push(...txt(`${bar} mm`, { x: x + P.scale / 2, y: y - 0.6, size: 0.6, align: "center", valign: "bottom", font: "mono", role: "text" }));
      }
      if (P.plate) out.push(...txt(G.textTokens ? G.textTokens(P.plate, ctx) : P.plate, { x: r.x + d + 2, y: r.y + r.h - d - 1.6, size: 0.8, font: "mono", valign: "middle", role: "text" }));
      return out;
    },
  });
})(window);
