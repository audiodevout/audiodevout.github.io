/** Generate geometric modules: star blocks, Truchet, Schotter, subdivision, circle packing, patterns. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const { S, mat, xform } = G;

  function square(r, size) {
    const s = Math.min(r.w, r.h) * size;
    return { x: r.x + (r.w - s) / 2, y: r.y + (r.h - s) / 2, s };
  }

  // ---------------------------------------------------------------- star blocks

  /**
   * Quilt-style block on an N×N grid with 8-fold (square) symmetry: one octant of cells picks
   * tiles (empty, full, half-square and quarter-square triangles), then it is reflected.
   */
  G.register({
    id: "starblock",
    name: "Grid star block",
    group: "Geometric",
    about: "A symmetric quilt block on a grid, like a notebook of stars. Outlines on Main, fills on Accents.",
    params: [
      { key: "cells", label: "Grid", type: "int", min: 2, max: 12, def: 6, hint: "Cells across; even numbers give a centre line." },
      { key: "size", label: "Size", type: "num", min: 0.2, max: 1, step: 0.01, def: 0.96 },
      { key: "density", label: "Density", type: "num", min: 0, max: 1, step: 0.01, def: 0.6 },
      { key: "solid", label: "Solid share", type: "num", min: 0, max: 1, step: 0.01, def: 0.5, hint: "How many shapes are filled" },
      { key: "rays", label: "Star rays", type: "int", min: 0, max: 32, def: 0 },
      { key: "frame", label: "Square frame", type: "bool", def: true },
      { key: "gridLines", label: "Show grid", type: "bool", def: false },
      ...G.fillParams("hatch", 0.22),
    ],
    draw(ctx, P) {
      const rng = ctx.rng;
      const N = Math.max(2, P.cells | 0);
      const { x, y, s } = square(ctx.rect, P.size);
      const c = s / N;
      const cx = x + s / 2;
      const cy = y + s / 2;
      const h = N / 2;
      // Octant cells in quadrant coords (u outward right, v outward down), 0 ≤ j ≤ i < ceil(h).
      const polys = [];
      const lines = [];
      const H = Math.ceil(h);
      const T = (pts) => pts.map(([u, v]) => [v, u]);
      for (let i = 0; i < H; i += 1) {
        for (let j = 0; j <= i; j += 1) {
          if (!rng.chance(P.density)) continue;
          const diag = i === j;
          const u0 = i;
          const v0 = j;
          const kinds = diag ? ["full", "hstA", "hstB"] : ["full", "hst0", "hst1", "hst2", "hst3", "qst0", "qst1", "qst2", "qst3", "line"];
          const k = rng.pick(kinds);
          let p = null;
          const A = [u0, v0];
          const B = [u0 + 1, v0];
          const C = [u0 + 1, v0 + 1];
          const D = [u0, v0 + 1];
          const M = [u0 + 0.5, v0 + 0.5];
          if (k === "full") p = [A, B, C, D, A];
          else if (k === "hstA") p = [A, B, D, A];
          else if (k === "hstB") p = [B, C, D, B];
          else if (k === "hst0") p = [A, B, C, A];
          else if (k === "hst1") p = [A, C, D, A];
          else if (k === "hst2") p = [A, B, D, A];
          else if (k === "hst3") p = [B, C, D, B];
          else if (k === "qst0") p = [A, B, M, A];
          else if (k === "qst1") p = [B, C, M, B];
          else if (k === "qst2") p = [C, D, M, C];
          else if (k === "qst3") p = [D, A, M, D];
          else if (k === "line") lines.push(rng.chance(0.5) ? [A, C] : [B, D]);
          if (p) {
            const solid = rng.chance(P.solid);
            polys.push({ p, solid });
            if (!diag) polys.push({ p: T(p), solid });
          }
          if (k === "line" && !diag) lines.push(T(lines[lines.length - 1]));
        }
      }
      // Reflect the quadrant into four; cut cells past the edge when N is odd.
      const quads = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
      const toMm = (sx, sy) => ([u, v]) => [cx + sx * Math.min(u, h) * c, cy + sy * Math.min(v, h) * c];
      const out = [];
      const solids = [];
      for (const [sx, sy] of quads) {
        const f = toMm(sx, sy);
        for (const { p, solid } of polys) {
          const pts = p.map(f);
          out.push(S(pts, "main", true));
          if (solid) solids.push(pts);
        }
        for (const l of lines) out.push(S(l.map(f), "main"));
      }
      out.push(...G.fill(solids, P.fill, P.fillMm, (P.fillAngle * Math.PI) / 180, "accent"));
      for (let i = 0; i < (P.rays | 0); i += 1) {
        const a = (G.TAU * i) / P.rays;
        const R = s / 2;
        const k = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
        out.push(G.lineS(cx, cy, cx + (R * Math.cos(a)) / k, cy + (R * Math.sin(a)) / k, "detail"));
      }
      if (P.gridLines) {
        for (let i = 1; i < N; i += 1) {
          out.push(G.lineS(x + i * c, y, x + i * c, y + s, "grid"), G.lineS(x, y + i * c, x + s, y + i * c, "grid"));
        }
      }
      if (P.frame) out.push(S(G.rectPts(x, y, s, s), "main", true));
      return out;
    },
  });

  // ---------------------------------------------------------------- truchet

  G.register({
    id: "truchet",
    name: "Truchet tiles",
    group: "Geometric",
    about: "Tiles that turn at random and join into long paths.",
    params: [
      { key: "style", label: "Tiles", type: "select", def: "arcs", options: [["arcs", "Quarter arcs"], ["lines", "Diagonals"], ["triangles", "Triangles"], ["mixed", "Mixed"]] },
      { key: "cell", label: "Tile", type: "num", min: 0.8, max: 12, step: 0.1, def: 3, unit: "mm" },
      { key: "split", label: "Split some tiles", type: "num", min: 0, max: 1, step: 0.05, def: 0.2 },
      { key: "bias", label: "Turn bias", type: "num", min: 0, max: 1, step: 0.01, def: 0.5 },
      ...G.fillParams("hatch", 0.3),
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const out = [];
      const solids = [];
      const tile = (x, y, c, depth) => {
        if (depth < 2 && c > 1.2 && rng.chance(P.split)) {
          const h = c / 2;
          tile(x, y, h, depth + 1);
          tile(x + h, y, h, depth + 1);
          tile(x, y + h, h, depth + 1);
          tile(x + h, y + h, h, depth + 1);
          return;
        }
        const turn = rng.chance(P.bias);
        const style = P.style === "mixed" ? rng.pick(["arcs", "lines", "triangles"]) : P.style;
        if (style === "arcs") {
          if (turn) {
            out.push(S(G.arcPts(x, y, c / 2, 0, Math.PI / 2), "main"), S(G.arcPts(x + c, y + c, c / 2, Math.PI, Math.PI * 1.5), "main"));
          } else {
            out.push(S(G.arcPts(x + c, y, c / 2, Math.PI / 2, Math.PI), "main"), S(G.arcPts(x, y + c, c / 2, -Math.PI / 2, 0), "main"));
          }
        } else if (style === "lines") {
          out.push(turn ? G.lineS(x, y, x + c, y + c, "main") : G.lineS(x + c, y, x, y + c, "main"));
        } else {
          const k = rng.int(0, 3);
          const corners = [[x, y], [x + c, y], [x + c, y + c], [x, y + c]];
          const tri = [corners[k], corners[(k + 1) % 4], corners[(k + 2) % 4], corners[k]];
          out.push(S(tri, "main", true));
          solids.push(tri);
        }
      };
      const n = Math.max(1, Math.ceil(r.w / P.cell));
      const m = Math.max(1, Math.ceil(r.h / P.cell));
      for (let j = 0; j < m; j += 1) for (let i = 0; i < n; i += 1) tile(r.x + i * P.cell, r.y + j * P.cell, P.cell, 0);
      return out.concat(G.fill(solids, P.fill, P.fillMm, (P.fillAngle * Math.PI) / 180, "accent"));
    },
  });

  // ---------------------------------------------------------------- schotter

  G.register({
    id: "schotter",
    name: "Schotter disorder",
    group: "Geometric",
    about: "A grid of squares that loosens into chaos, after Georg Nees. Sweep Disorder for order dissolving across the set.",
    params: [
      { key: "cols", label: "Columns", type: "int", min: 2, max: 40, def: 12 },
      { key: "rows", label: "Rows", type: "int", min: 2, max: 30, def: 8 },
      { key: "disorder", label: "Disorder", type: "num", min: 0, max: 2, step: 0.01, def: 1 },
      { key: "maxTurn", label: "Max turn", type: "num", min: 0, max: 180, step: 1, def: 45, unit: "°" },
      { key: "maxShift", label: "Max shift", type: "num", min: 0, max: 2, step: 0.01, def: 0.5, hint: "In square sizes" },
      { key: "dir", label: "Grows", type: "select", def: "down", options: [["down", "Top to bottom"], ["up", "Bottom to top"], ["right", "Left to right"], ["out", "Centre outwards"], ["in", "Edges inwards"], ["flat", "Evenly"]] },
      { key: "shape", label: "Shape", type: "select", def: "square", options: [["square", "Squares"], ["circle", "Circles"], ["tri", "Triangles"], ["cross", "Crosses"]] },
      { key: "solid", label: "Solid share", type: "num", min: 0, max: 1, step: 0.01, def: 0 },
      ...G.fillParams("hatch", 0.25),
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const cols = Math.max(2, P.cols | 0);
      const rows = Math.max(2, P.rows | 0);
      const c = Math.min(r.w / cols, r.h / rows);
      const ox = r.x + (r.w - c * cols) / 2;
      const oy = r.y + (r.h - c * rows) / 2;
      const out = [];
      const solids = [];
      for (let j = 0; j < rows; j += 1) {
        for (let i = 0; i < cols; i += 1) {
          const u = i / (cols - 1);
          const v = j / (rows - 1);
          const d = Math.hypot(u - 0.5, v - 0.5) / 0.7071;
          const w = { down: v, up: 1 - v, right: u, out: d, in: 1 - d, flat: 0.5 }[P.dir] ?? v;
          const k = w * P.disorder;
          const a = rng.float(-1, 1) * k * (P.maxTurn * Math.PI) / 180;
          const dx = rng.float(-1, 1) * k * P.maxShift * c;
          const dy = rng.float(-1, 1) * k * P.maxShift * c;
          const cx = ox + (i + 0.5) * c + dx;
          const cy = oy + (j + 0.5) * c + dy;
          const h = c * 0.5;
          let pts;
          if (P.shape === "circle") pts = G.circlePts(cx, cy, h * 0.9, 24);
          else if (P.shape === "tri") pts = G.ngonPts(cx, cy, h, 3, a - Math.PI / 2);
          else if (P.shape === "cross") {
            const m = mat.about(cx, cy, mat.rot(a));
            out.push(S([[cx - h, cy], [cx + h, cy]].map((p) => mat.apply(m, p)), "main"), S([[cx, cy - h], [cx, cy + h]].map((p) => mat.apply(m, p)), "main"));
            continue;
          } else pts = G.rectPts(cx - h, cy - h, c, c).map((p) => mat.apply(mat.about(cx, cy, mat.rot(a)), p));
          out.push(S(pts, "main", true));
          if (rng.chance(P.solid)) solids.push(pts);
        }
      }
      return out.concat(G.fill(solids, P.fill, P.fillMm, (P.fillAngle * Math.PI) / 180, "accent"));
    },
  });

  // ---------------------------------------------------------------- subdivision

  G.register({
    id: "subdivide",
    name: "Recursive subdivision",
    group: "Geometric",
    about: "Splits the window again and again, then fills some pieces.",
    params: [
      { key: "depth", label: "Depth", type: "int", min: 1, max: 10, def: 6 },
      { key: "minMm", label: "Smallest", type: "num", min: 0.5, max: 12, step: 0.1, def: 2, unit: "mm" },
      { key: "stop", label: "Stop early", type: "num", min: 0, max: 0.9, step: 0.01, def: 0.15 },
      { key: "inset", label: "Inset", type: "num", min: 0, max: 2, step: 0.05, def: 0.25, unit: "mm" },
      { key: "solid", label: "Solid share", type: "num", min: 0, max: 1, step: 0.01, def: 0.25 },
      { key: "circles", label: "Circles", type: "num", min: 0, max: 1, step: 0.01, def: 0.1 },
      { key: "even", label: "Halves only", type: "bool", def: false },
      ...G.fillParams("hatch", 0.25),
    ],
    draw(ctx, P) {
      const rng = ctx.rng;
      const out = [];
      const solids = [];
      const leaf = (x, y, w, h) => {
        const ins = Math.min(P.inset, w / 3, h / 3);
        const rr = { x: x + ins, y: y + ins, w: w - 2 * ins, h: h - 2 * ins };
        if (rr.w <= 0.05 || rr.h <= 0.05) return;
        const pts = G.rectPts(rr.x, rr.y, rr.w, rr.h);
        out.push(S(pts, "main", true));
        if (rng.chance(P.solid)) solids.push(pts);
        else if (rng.chance(P.circles)) {
          const R = Math.min(rr.w, rr.h) * 0.4;
          out.push(G.circleS(rr.x + rr.w / 2, rr.y + rr.h / 2, R, "detail"));
        }
      };
      const go = (x, y, w, h, d) => {
        const vert = w > h ? rng.chance(0.75) : rng.chance(0.25);
        const len = vert ? w : h;
        if (d <= 0 || len < P.minMm * 2 || (d < P.depth - 1 && rng.chance(P.stop))) return leaf(x, y, w, h);
        const f = P.even ? 0.5 : rng.pick([0.5, 1 / 3, 2 / 3, 0.25, 0.75, rng.float(0.2, 0.8)]);
        if (vert) {
          go(x, y, w * f, h, d - 1);
          go(x + w * f, y, w * (1 - f), h, d - 1);
        } else {
          go(x, y, w, h * f, d - 1);
          go(x, y + h * f, w, h * (1 - f), d - 1);
        }
      };
      const r = ctx.rect;
      go(r.x, r.y, r.w, r.h, P.depth);
      return out.concat(G.fill(solids, P.fill, P.fillMm, (P.fillAngle * Math.PI) / 180, "accent"));
    },
  });

  // ---------------------------------------------------------------- circle packing

  G.register({
    id: "circlepack",
    name: "Circle packing",
    group: "Geometric",
    about: "Circles that grow until they touch, some with rings inside.",
    params: [
      { key: "count", label: "Tries", type: "int", min: 10, max: 4000, def: 900 },
      { key: "minR", label: "Smallest", type: "num", min: 0.2, max: 6, step: 0.05, def: 0.5, unit: "mm" },
      { key: "maxR", label: "Largest", type: "num", min: 0.5, max: 14, step: 0.1, def: 5, unit: "mm" },
      { key: "gap", label: "Gap", type: "num", min: 0, max: 2, step: 0.05, def: 0.3, unit: "mm" },
      { key: "rings", label: "Rings", type: "num", min: 0, max: 1, step: 0.01, def: 0.35 },
      { key: "ringMm", label: "Ring spacing", type: "num", min: 0.15, max: 3, step: 0.05, def: 0.5, unit: "mm" },
      { key: "solid", label: "Solid share", type: "num", min: 0, max: 1, step: 0.01, def: 0.1 },
      ...G.fillParams("hatch", 0.22),
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const placed = [];
      const free = (x, y) => {
        let m = Math.min(x - r.x, r.x + r.w - x, y - r.y, r.y + r.h - y, P.maxR);
        for (const c of placed) {
          m = Math.min(m, Math.hypot(x - c[0], y - c[1]) - c[2] - P.gap);
          if (m < P.minR) return 0;
        }
        return m;
      };
      // Largest circles first: try many points, keep the roomiest of each batch.
      const tries = Math.max(10, P.count | 0);
      for (let t = 0; t < tries; t += 1) {
        const x = rng.float(r.x, r.x + r.w);
        const y = rng.float(r.y, r.y + r.h);
        const R = free(x, y);
        if (R >= P.minR) placed.push([x, y, R * rng.float(0.75, 1)]);
      }
      const out = [];
      const solids = [];
      for (const [x, y, R] of placed) {
        out.push(G.circleS(x, y, R, "main"));
        if (rng.chance(P.solid)) solids.push(G.circlePts(x, y, R));
        else if (rng.chance(P.rings)) for (let q = R - P.ringMm; q > P.ringMm * 0.6; q -= P.ringMm) out.push(G.circleS(x, y, q, "detail"));
      }
      return out.concat(G.fill(solids, P.fill, P.fillMm, (P.fillAngle * Math.PI) / 180, "accent"));
    },
  });

  // ---------------------------------------------------------------- patterns (patchwork fills)

  G.register({
    id: "pattern",
    name: "Pattern",
    group: "Geometric",
    about: "Stripes, checks, dots, triangles and more across the window. Patchwork fills its zones with these.",
    params: [
      {
        key: "style",
        label: "Pattern",
        type: "select",
        def: "checks",
        options: [["stripes", "Stripes"], ["checks", "Checks"], ["dots", "Dots"], ["triangles", "Triangles"], ["zigzag", "Zigzag"], ["grid", "Grid"], ["diamonds", "Diamonds"], ["waves", "Waves"], ["bricks", "Bricks"], ["circles", "Rings"]],
      },
      { key: "spacing", label: "Repeat", type: "num", min: 0.3, max: 10, step: 0.05, def: 1.2, unit: "mm" },
      { key: "angle", label: "Angle", type: "num", min: -90, max: 90, step: 1, def: 0, unit: "°" },
      { key: "ratio", label: "Line / gap", type: "num", min: 0.1, max: 0.9, step: 0.01, def: 0.5 },
      ...G.fillParams("hatch", 0.2),
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const R = Math.hypot(r.w, r.h) / 2 + P.spacing;
      const a = P.spacing;
      const out = [];
      const solids = [];
      const x0 = cx - R;
      const y0 = cy - R;
      const n = Math.ceil((2 * R) / a);
      switch (P.style) {
        case "stripes":
          for (let i = 0; i <= n; i += 1) {
            const y = y0 + i * a;
            solids.push([[x0, y], [x0 + 2 * R, y], [x0 + 2 * R, y + a * P.ratio], [x0, y + a * P.ratio], [x0, y]]);
          }
          break;
        case "checks":
          for (let j = 0; j <= n; j += 1) for (let i = 0; i <= n; i += 1) if ((i + j) % 2 === 0) solids.push(G.rectPts(x0 + i * a, y0 + j * a, a, a));
          break;
        case "dots":
          for (let j = 0; j <= n; j += 1) for (let i = 0; i <= n; i += 1) solids.push(G.circlePts(x0 + (i + (j % 2) * 0.5) * a, y0 + j * a * 0.866, a * P.ratio * 0.5, 16));
          break;
        case "triangles":
          for (let j = 0; j <= n; j += 1)
            for (let i = 0; i <= n; i += 1) {
              const x = x0 + i * a;
              const y = y0 + j * a;
              solids.push((i + j) % 2 ? [[x, y], [x + a, y], [x, y + a], [x, y]] : [[x + a, y], [x + a, y + a], [x, y + a], [x + a, y]]);
            }
          break;
        case "zigzag":
          for (let j = 0; j <= n; j += 1) {
            const pts = [];
            for (let i = 0; i <= n * 2; i += 1) pts.push([x0 + (i * a) / 2, y0 + j * a + (i % 2 ? a * P.ratio : 0)]);
            out.push(S(pts, "main"));
          }
          break;
        case "grid":
          for (let i = 0; i <= n; i += 1) out.push(G.lineS(x0 + i * a, y0, x0 + i * a, y0 + 2 * R, "main"), G.lineS(x0, y0 + i * a, x0 + 2 * R, y0 + i * a, "main"));
          break;
        case "diamonds":
          for (let j = 0; j <= n; j += 1)
            for (let i = 0; i <= n; i += 1) solids.push(G.ngonPts(x0 + (i + (j % 2) * 0.5) * a, y0 + j * a * 0.5, a * 0.5 * P.ratio * 1.6, 4, 0));
          break;
        case "waves":
          for (let j = 0; j <= n; j += 1) {
            const pts = [];
            for (let x = x0; x <= x0 + 2 * R; x += a / 8) pts.push([x, y0 + j * a + Math.sin((x / a) * Math.PI) * a * P.ratio * 0.5]);
            out.push(S(pts, "main"));
          }
          break;
        case "bricks":
          for (let j = 0; j <= n; j += 1) {
            const y = y0 + j * a;
            out.push(G.lineS(x0, y, x0 + 2 * R, y, "main"));
            for (let i = 0; i <= n / 2; i += 1) {
              const x = x0 + (i * 2 + (j % 2)) * a;
              out.push(G.lineS(x, y, x, y + a, "main"));
            }
          }
          break;
        case "circles":
          for (let j = 0; j <= n / 2; j += 1)
            for (let i = 0; i <= n / 2; i += 1) {
              const x = x0 + i * a * 2;
              const y = y0 + j * a * 2;
              for (let q = a; q > a * 0.2; q -= a * (1 - P.ratio) * 0.8 + 0.1) out.push(G.circleS(x, y, q, "main", 20));
            }
          break;
        default:
          break;
      }
      let res = out.concat(solids.length ? G.fill(solids, P.fill === "none" ? "outline" : P.fill, P.fillMm, (P.fillAngle * Math.PI) / 180, "main") : []);
      if (P.fill === "hatch" || P.fill === "cross" || P.fill === "dots") res = res.concat(solids.map((p) => S(p, "detail", true)));
      if (P.angle) res = xform(res, mat.about(cx, cy, mat.rot((P.angle * Math.PI) / 180)));
      return G.clipRect(res, r);
    },
  });
})(window);
