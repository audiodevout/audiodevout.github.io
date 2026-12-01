/** Generate combinators: modules that arrange other modules. Children are drawn through Gen.drawKids. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const { S, mat, xform, clipPolys, clipRect } = G;

  function inset(r, d) {
    return { x: r.x + d, y: r.y + d, w: Math.max(0.1, r.w - 2 * d), h: Math.max(0.1, r.h - 2 * d) };
  }

  G.register({
    id: "stack",
    name: "Stack",
    group: "Combine",
    container: true,
    about: "Draws its modules on top of each other.",
    params: [],
    draw(ctx, P, kids) {
      return G.drawKids(kids, ctx);
    },
  });

  G.register({
    id: "grid",
    name: "Blocks grid",
    group: "Combine",
    container: true,
    about: "Repeats its modules in a grid of blocks, each block with its own seed.",
    params: [
      { key: "cols", label: "Columns", type: "int", min: 1, max: 12, def: 3 },
      { key: "rows", label: "Rows", type: "int", min: 1, max: 12, def: 2 },
      { key: "gap", label: "Gap", type: "num", min: 0, max: 6, step: 0.1, def: 1, unit: "mm" },
      { key: "square", label: "Square blocks", type: "bool", def: true },
      { key: "vary", label: "Each block its own seed", type: "bool", def: true },
      { key: "border", label: "Block borders", type: "bool", def: true },
      { key: "mirror", label: "Mirror alternate blocks", type: "bool", def: false },
    ],
    draw(ctx, P, kids) {
      const r = ctx.rect;
      const cols = Math.max(1, P.cols | 0);
      const rows = Math.max(1, P.rows | 0);
      let cw = (r.w - P.gap * (cols + 1)) / cols;
      let ch = (r.h - P.gap * (rows + 1)) / rows;
      if (P.square) cw = ch = Math.min(cw, ch);
      const ox = r.x + (r.w - (cols * cw + (cols - 1) * P.gap)) / 2;
      const oy = r.y + (r.h - (rows * ch + (rows - 1) * P.gap)) / 2;
      const out = [];
      for (let j = 0; j < rows; j += 1) {
        for (let i = 0; i < cols; i += 1) {
          const cell = { x: ox + i * (cw + P.gap), y: oy + j * (ch + P.gap), w: cw, h: ch };
          let part = G.drawKids(kids, ctx, cell, P.vary ? `cell${j * cols + i}` : null);
          if (P.mirror && (i + j) % 2) part = xform(part, mat.about(cell.x + cw / 2, cell.y + ch / 2, mat.scl(-1, 1)));
          out.push(...part);
          if (P.border) out.push(S(G.rectPts(cell.x, cell.y, cw, ch), "grid", true));
        }
      }
      return out;
    },
  });

  /** Recursive guillotine split; some rects become two triangles. */
  function zones(rng, r, depth, minMm, diag) {
    const out = [];
    const split = (x, y, w, h, d) => {
      const canW = w > minMm * 2;
      const canH = h > minMm * 2;
      if (d <= 0 || (!canW && !canH) || (d < depth && rng.chance(0.18))) {
        if (rng.chance(diag)) {
          const tl = rng.chance(0.5);
          const a = tl ? [[x, y], [x + w, y], [x, y + h], [x, y]] : [[x, y], [x + w, y], [x + w, y + h], [x, y]];
          const b = tl ? [[x + w, y], [x + w, y + h], [x, y + h], [x + w, y]] : [[x, y], [x + w, y + h], [x, y + h], [x, y]];
          out.push({ poly: a, rect: { x, y, w, h } }, { poly: b, rect: { x, y, w, h } });
        } else out.push({ poly: G.rectPts(x, y, w, h), rect: { x, y, w, h } });
        return;
      }
      const vertical = canW && (!canH || (w > h ? rng.chance(0.7) : rng.chance(0.3)));
      const f = rng.float(0.3, 0.7);
      if (vertical) {
        split(x, y, w * f, h, d - 1);
        split(x + w * f, y, w * (1 - f), h, d - 1);
      } else {
        split(x, y, w, h * f, d - 1);
        split(x, y + h * f, w, h * (1 - f), d - 1);
      }
    };
    split(r.x, r.y, r.w, r.h, depth);
    return out;
  }

  G.register({
    id: "patchwork",
    name: "Patchwork",
    group: "Combine",
    container: true,
    about: "Splits the slide into rectangles and triangles. Each zone gets one of its modules, or a pattern when it has none.",
    params: [
      { key: "depth", label: "Splits", type: "int", min: 1, max: 8, def: 4 },
      { key: "minMm", label: "Smallest zone", type: "num", min: 1, max: 20, step: 0.5, def: 4, unit: "mm" },
      { key: "diag", label: "Triangles", type: "num", min: 0, max: 1, step: 0.05, def: 0.3 },
      { key: "border", label: "Zone outlines", type: "bool", def: true },
      { key: "blank", label: "Empty zones", type: "num", min: 0, max: 0.8, step: 0.05, def: 0.1 },
    ],
    draw(ctx, P, kids) {
      const rng = ctx.rng;
      const zs = zones(rng.fork("zones"), ctx.rect, P.depth, P.minMm, P.diag);
      const out = [];
      const live = kids.filter((k) => k.on !== false);
      zs.forEach((z, i) => {
        const zr = rng.fork(`z${i}`);
        if (P.border) out.push(S(z.poly, "grid", true));
        if (zr.chance(P.blank)) return;
        let part;
        if (live.length) {
          const kid = live[Math.floor(zr.next() * live.length) % live.length];
          part = G.drawKids([kid], ctx, z.rect, `zone${i}`);
        } else {
          const pat = G.node("pattern", { style: zr.pick(PATTERN_STYLES), spacing: zr.float(0.5, 1.6), angle: zr.pick([0, 45, 90, -45]) });
          pat.id = `pz${i}`;
          part = G.drawKids([pat], ctx, z.rect, `zone${i}`);
        }
        out.push(...clipPolys(part, [z.poly], true));
      });
      return out;
    },
  });
  const PATTERN_STYLES = ["stripes", "checks", "dots", "triangles", "zigzag", "grid", "diamonds", "waves", "bricks", "circles"];
  G.PATTERN_STYLES = PATTERN_STYLES;

  G.register({
    id: "symmetry",
    name: "Symmetry",
    group: "Combine",
    container: true,
    about: "Mirrors or rotates its modules about the slide centre. Kaleidoscope cuts a wedge and repeats it.",
    params: [
      {
        key: "mode",
        label: "Mode",
        type: "select",
        def: "kaleido",
        options: [["mx", "Mirror left–right"], ["my", "Mirror top–bottom"], ["mxy", "Mirror both"], ["rot", "Rotate copies"], ["kaleido", "Kaleidoscope"]],
      },
      { key: "folds", label: "Folds", type: "int", min: 2, max: 24, def: 8 },
      { key: "angle", label: "Turn", type: "num", min: -180, max: 180, step: 1, def: 0, unit: "°" },
    ],
    draw(ctx, P, kids) {
      const r = ctx.rect;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const R = Math.hypot(r.w, r.h);
      // A square just big enough that the wedge reaches the window corners after turning.
      const big = { x: cx - R / 2, y: cy - R / 2, w: R, h: R };
      const turn = (P.angle * Math.PI) / 180;
      if (P.mode === "mx" || P.mode === "my" || P.mode === "mxy") {
        let half = G.drawKids(kids, ctx);
        const flipX = mat.about(cx, cy, mat.scl(-1, 1));
        const flipY = mat.about(cx, cy, mat.scl(1, -1));
        if (P.mode === "mx" || P.mode === "mxy") {
          half = clipRect(half, { x: r.x, y: r.y, w: r.w / 2, h: r.h });
          half = half.concat(xform(half, flipX));
        }
        if (P.mode === "my" || P.mode === "mxy") {
          half = clipRect(half, { x: r.x, y: r.y, w: r.w, h: r.h / 2 });
          half = half.concat(xform(half, flipY));
        }
        return half;
      }
      const n = Math.max(2, P.folds | 0);
      const src = G.drawKids(kids, ctx, big);
      const out = [];
      if (P.mode === "rot") {
        for (let i = 0; i < n; i += 1) out.push(...xform(src, mat.about(cx, cy, mat.rot(turn + (G.TAU * i) / n))));
        return out;
      }
      const w = G.TAU / n;
      const wedge = [[cx, cy], [cx + R * 2 * Math.cos(-w / 2), cy + R * 2 * Math.sin(-w / 2)], [cx + R * 2 * Math.cos(w / 2), cy + R * 2 * Math.sin(w / 2)], [cx, cy]];
      const piece = clipPolys(src, [wedge], true);
      for (let i = 0; i < n; i += 1) {
        let m = mat.about(cx, cy, mat.rot(turn + w * i));
        if (i % 2) m = mat.mul(m, mat.about(cx, cy, mat.scl(1, -1)));
        out.push(...xform(piece, m));
      }
      return out;
    },
  });

  G.register({
    id: "transform",
    name: "Transform",
    group: "Combine",
    container: true,
    about: "Scales, turns and moves its modules. Sweep Scale for a zoom across the slides.",
    params: [
      { key: "scale", label: "Scale", type: "num", min: 0.05, max: 20, step: 0.05, def: 1 },
      { key: "angle", label: "Turn", type: "num", min: -360, max: 360, step: 1, def: 0, unit: "°" },
      { key: "dx", label: "Move X", type: "num", min: -100, max: 100, step: 1, def: 0, unit: "%" },
      { key: "dy", label: "Move Y", type: "num", min: -100, max: 100, step: 1, def: 0, unit: "%" },
      { key: "cover", label: "Fill the window when turned", type: "bool", def: true },
    ],
    draw(ctx, P, kids) {
      const r = ctx.rect;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const s = Math.max(0.01, P.scale);
      const grow = P.cover && (P.angle % 360 || s < 1) ? Math.max(1, Math.hypot(r.w, r.h) / Math.min(r.w, r.h) / s) : 1;
      const src = { x: cx - (r.w * grow) / 2, y: cy - (r.h * grow) / 2, w: r.w * grow, h: r.h * grow };
      const part = G.drawKids(kids, ctx, src);
      let m = mat.about(cx, cy, mat.mul(mat.rot((P.angle * Math.PI) / 180), mat.scl(s)));
      m = mat.mul(mat.tr((P.dx / 100) * r.w, (P.dy / 100) * r.h), m);
      return xform(part, m);
    },
  });

  function shapePoly(shape, r, P) {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const R = (Math.min(r.w, r.h) / 2) * P.size;
    switch (shape) {
      case "circle":
        return [G.circlePts(cx, cy, R, 96)];
      case "ellipse":
        return [G.ellipsePts(cx, cy, (r.w / 2) * P.size, (r.h / 2) * P.size, 0, 120)];
      case "hexagon":
        return [G.ngonPts(cx, cy, R, 6, Math.PI / 6)];
      case "diamond":
        return [G.ngonPts(cx, cy, R, 4, 0)];
      case "ring":
        return [G.circlePts(cx, cy, R, 96), G.circlePts(cx, cy, R * 0.55, 96)];
      case "star": {
        const pts = [];
        for (let i = 0; i <= 10; i += 1) {
          const a = -Math.PI / 2 + (Math.PI * i) / 5;
          const rr = i % 2 ? R * 0.45 : R;
          pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
        }
        return [pts];
      }
      default:
        return [];
    }
  }

  G.register({
    id: "mask",
    name: "Mask",
    group: "Combine",
    container: true,
    about: "Keeps its modules only inside (or outside) a shape. Shape 'First module' uses the closed outlines the first module draws.",
    params: [
      {
        key: "shape",
        label: "Shape",
        type: "select",
        def: "circle",
        options: [["circle", "Circle"], ["ellipse", "Ellipse"], ["hexagon", "Hexagon"], ["diamond", "Diamond"], ["star", "Star"], ["ring", "Ring"], ["first", "First module"]],
      },
      { key: "size", label: "Size", type: "num", min: 0.1, max: 1.5, step: 0.01, def: 0.9 },
      { key: "outside", label: "Keep outside instead", type: "bool", def: false },
      { key: "outline", label: "Draw the outline", type: "bool", def: true },
    ],
    draw(ctx, P, kids) {
      let polys;
      let rest = kids;
      const out = [];
      if (P.shape === "first") {
        const first = kids[0] ? G.drawKids([kids[0]], ctx) : [];
        polys = first.filter((s) => s.closed).map((s) => s.pts);
        rest = kids.slice(1);
        if (P.outline) out.push(...first);
      } else {
        polys = shapePoly(P.shape, ctx.rect, P);
        if (P.outline) out.push(...polys.map((p) => S(p, "accent", true)));
      }
      const part = G.drawKids(rest, ctx);
      return out.concat(clipPolys(part, polys, !P.outside));
    },
  });

  G.register({
    id: "collage",
    name: "Collage",
    group: "Combine",
    container: true,
    about: "Scatters pieces of its modules at random sizes, angles and places. With no modules it picks from the whole library.",
    params: [
      { key: "pieces", label: "Pieces", type: "int", min: 1, max: 24, def: 6 },
      { key: "minSize", label: "Smallest", type: "num", min: 0.05, max: 1, step: 0.01, def: 0.25 },
      { key: "maxSize", label: "Largest", type: "num", min: 0.1, max: 1.5, step: 0.01, def: 0.7 },
      { key: "turn", label: "Max turn", type: "num", min: 0, max: 180, step: 1, def: 20, unit: "°" },
      { key: "frames", label: "Frame each piece", type: "bool", def: true },
      { key: "knockout", label: "Pieces cover what is under them", type: "bool", def: true },
    ],
    draw(ctx, P, kids) {
      const r = ctx.rect;
      const rng = ctx.rng.fork("collage");
      const live = kids.filter((k) => k.on !== false);
      const pool = [...G.modules.values()].filter((m) => !m.container && m.collage !== false).map((m) => m.id);
      let out = [];
      for (let i = 0; i < Math.max(1, P.pieces | 0); i += 1) {
        const pr = rng.fork(`p${i}`);
        const s = pr.float(Math.min(P.minSize, P.maxSize), Math.max(P.minSize, P.maxSize));
        const w = r.w * s;
        const h = r.h * s * pr.float(0.6, 1.4);
        const x = r.x + pr.float(-0.1, 1.1) * (r.w - w * 0.8) - w * 0.1;
        const y = r.y + pr.float(-0.1, 1.1) * (r.h - h * 0.8) - h * 0.1;
        const rect = { x, y, w, h };
        let kid;
        if (live.length) kid = live[Math.floor(pr.next() * live.length) % live.length];
        else {
          kid = G.node(pr.pick(pool));
          kid.id = `cp${i}`;
        }
        let part = G.drawKids([kid], ctx, rect, `piece${i}`);
        if (P.frames) part.push(S(G.rectPts(x, y, w, h), "grid", true));
        const m = mat.about(x + w / 2, y + h / 2, mat.rot((pr.float(-1, 1) * P.turn * Math.PI) / 180));
        part = xform(part, m);
        if (P.knockout) {
          const poly = G.rectPts(x, y, w, h).map((p) => mat.apply(m, p));
          out = clipPolys(out, [poly], false);
        }
        out.push(...part);
      }
      return out;
    },
  });
})(window);
