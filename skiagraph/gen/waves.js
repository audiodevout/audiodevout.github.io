/** Generate wave modules: cymatics (Chladni plates), interference, ripples, harmonograph. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const { S } = G;

  /** Bessel J_n(x) by its integral form; plenty for drawing. */
  function besselJ(n, x) {
    const N = 40;
    let s = 0;
    for (let i = 0; i < N; i += 1) {
      const t = (Math.PI * (i + 0.5)) / N;
      s += Math.cos(n * t - x * Math.sin(t));
    }
    return s / N;
  }
  // First zeros of J_n, for circular plate modes (n = 0…5, k = 1…4).
  const JZ = [
    [2.405, 5.52, 8.654, 11.79],
    [3.832, 7.016, 10.17, 13.32],
    [5.136, 8.417, 11.62, 14.8],
    [6.38, 9.761, 13.02, 16.22],
    [7.588, 11.06, 14.37, 17.62],
    [8.771, 12.34, 15.7, 19],
  ];

  G.register({
    id: "cymatics",
    name: "Cymatics plate",
    group: "Waves",
    about: "Chladni figures: the still lines of a vibrating plate. The seed picks the frequency unless you set the modes.",
    params: [
      { key: "plate", label: "Plate", type: "select", def: "square", options: [["square", "Square block"], ["circle", "Round plate"], ["window", "Whole window"]] },
      { key: "n", label: "Mode n", type: "int", min: 0, max: 16, def: 0, hint: "0 = let the seed choose" },
      { key: "m", label: "Mode m", type: "int", min: 0, max: 16, def: 0, hint: "0 = let the seed choose" },
      { key: "maxMode", label: "Highest mode", type: "int", min: 2, max: 16, def: 7 },
      { key: "mix", label: "Mix", type: "num", min: -1, max: 1, step: 0.01, def: -1, hint: "−1 and 1 are the classic figures; between them they morph" },
      { key: "bands", label: "Lines per node", type: "int", min: 1, max: 9, def: 3 },
      { key: "band", label: "Line spacing", type: "num", min: 0.01, max: 0.5, step: 0.005, def: 0.08 },
      { key: "style", label: "Draw as", type: "select", def: "lines", options: [["lines", "Lines"], ["sand", "Sand dots"], ["both", "Lines and sand"]] },
      { key: "sand", label: "Sand grains", type: "int", min: 100, max: 8000, def: 1800 },
      { key: "size", label: "Size", type: "num", min: 0.2, max: 1, step: 0.01, def: 0.96 },
      { key: "frame", label: "Plate outline", type: "bool", def: true },
      { key: "res", label: "Detail", type: "num", min: 0.05, max: 0.6, step: 0.01, def: 0.15, unit: "mm" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const hi = Math.max(2, P.maxMode | 0);
      let n = P.n | 0;
      let m = P.m | 0;
      if (!n) n = rng.int(1, hi);
      if (!m) {
        m = rng.int(1, hi);
        if (m === n) m = (m % hi) + 1;
      }
      let box;
      if (P.plate === "window") box = { x: r.x, y: r.y, w: r.w, h: r.h };
      else {
        const s = Math.min(r.w, r.h) * P.size;
        box = { x: r.x + (r.w - s) / 2, y: r.y + (r.h - s) / 2, w: s, h: s };
      }
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      const R = Math.min(box.w, box.h) / 2;
      const a = 1;
      const b = P.mix;
      const phase = ctx.time * Math.PI * 2;
      let f;
      if (P.plate === "circle") {
        const nn = Math.min(5, n % 6);
        const kk = JZ[nn][(m - 1) % 4];
        f = (x, y) => {
          const dx = x - cx;
          const dy = y - cy;
          const rr = Math.hypot(dx, dy) / R;
          if (rr > 1) return 1;
          return besselJ(nn, kk * rr) * Math.cos(nn * Math.atan2(dy, dx) + phase) * (1 + 0.6 * b) + 0.4 * (1 - Math.abs(b)) * besselJ(0, JZ[0][(m - 1) % 4] * rr);
        };
      } else {
        f = (x, y) => {
          const u = (x - box.x) / box.w;
          const v = (y - box.y) / box.h;
          return a * Math.cos(n * Math.PI * u) * Math.cos(m * Math.PI * v + phase * 0) + b * Math.cos(m * Math.PI * u) * Math.cos(n * Math.PI * v);
        };
      }
      const levels = [];
      const k = Math.max(1, P.bands | 0);
      for (let i = 0; i < k; i += 1) levels.push((i - (k - 1) / 2) * P.band);
      const out = [];
      if (P.style !== "sand") out.push(...G.contours(f, box, Math.max(0.05, P.res), levels, "main"));
      if (P.style !== "lines") {
        const sig = Math.max(0.02, P.band) * 1.2;
        let placed = 0;
        for (let t = 0; t < P.sand * 30 && placed < P.sand; t += 1) {
          const x = rng.float(box.x, box.x + box.w);
          const y = rng.float(box.y, box.y + box.h);
          if (P.plate === "circle" && Math.hypot(x - cx, y - cy) > R) continue;
          if (rng.next() < Math.exp(-Math.abs(f(x, y)) / sig)) {
            out.push(G.circleS(x, y, 0.06, "detail", 6));
            placed += 1;
          }
        }
      }
      if (P.plate === "circle") {
        const clipped = G.clipPolys(out, [G.circlePts(cx, cy, R, 120)], true);
        if (P.frame) clipped.push(G.circleS(cx, cy, R, "accent", 120));
        return clipped;
      }
      if (P.frame) out.push(S(G.rectPts(box.x, box.y, box.w, box.h), "accent", true));
      return out;
    },
  });

  G.register({
    id: "interference",
    name: "Wave interference",
    group: "Waves",
    about: "Contours of waves from point sources adding up. Motion moves the phase across the slides.",
    params: [
      { key: "sources", label: "Sources", type: "int", min: 1, max: 8, def: 3 },
      { key: "wave", label: "Wavelength", type: "num", min: 0.4, max: 12, step: 0.05, def: 2.5, unit: "mm" },
      { key: "levels", label: "Contours", type: "int", min: 1, max: 9, def: 3 },
      { key: "decay", label: "Fade with distance", type: "num", min: 0, max: 1, step: 0.01, def: 0.3 },
      { key: "spread", label: "Source spread", type: "num", min: 0, max: 1.5, step: 0.01, def: 0.7 },
      { key: "markers", label: "Mark sources", type: "bool", def: true },
      { key: "res", label: "Detail", type: "num", min: 0.06, max: 0.6, step: 0.01, def: 0.16, unit: "mm" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const src = [];
      for (let i = 0; i < Math.max(1, P.sources | 0); i += 1) {
        src.push([cx + rng.float(-0.5, 0.5) * r.w * P.spread, cy + rng.float(-0.5, 0.5) * r.h * P.spread, rng.float(0, Math.PI * 2)]);
      }
      const k = (Math.PI * 2) / Math.max(0.1, P.wave);
      const ph = ctx.time * Math.PI * 2;
      const f = (x, y) => {
        let s = 0;
        for (const [sx, sy, p] of src) {
          const d = Math.hypot(x - sx, y - sy);
          s += Math.sin(k * d - ph + p) / (1 + P.decay * d * 0.3);
        }
        return s / src.length;
      };
      const lv = [];
      const L = Math.max(1, P.levels | 0);
      for (let i = 0; i < L; i += 1) lv.push(L === 1 ? 0 : -0.5 + i / (L - 1));
      const out = G.contours(f, r, Math.max(0.06, P.res), lv, "main");
      if (P.markers) {
        for (const [sx, sy] of src) {
          out.push(G.circleS(sx, sy, 0.6, "accent", 16), G.lineS(sx - 1, sy, sx + 1, sy, "accent"), G.lineS(sx, sy - 1, sx, sy + 1, "accent"));
        }
      }
      return out;
    },
  });

  G.register({
    id: "ripples",
    name: "Ripples",
    group: "Waves",
    about: "Rings spreading from drops. Later drops stop at the earlier rings. Motion grows them across the slides.",
    params: [
      { key: "drops", label: "Drops", type: "int", min: 1, max: 30, def: 6 },
      { key: "spacing", label: "Ring spacing", type: "num", min: 0.15, max: 4, step: 0.05, def: 0.6, unit: "mm" },
      { key: "maxR", label: "Largest", type: "num", min: 1, max: 40, step: 0.5, def: 9, unit: "mm" },
      { key: "wobble", label: "Wobble", type: "num", min: 0, max: 1, step: 0.01, def: 0.15 },
      { key: "merge", label: "Rings meet instead of crossing", type: "bool", def: true },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const out = [];
      const disks = [];
      const grow = 0.35 + 0.65 * Math.min(1, 0.4 + ctx.time);
      for (let i = 0; i < Math.max(1, P.drops | 0); i += 1) {
        const x = rng.float(r.x, r.x + r.w);
        const y = rng.float(r.y, r.y + r.h);
        const maxR = P.maxR * rng.float(0.4, 1) * grow;
        const rings = [];
        for (let q = P.spacing; q <= maxR; q += P.spacing) {
          const pts = [];
          const steps = Math.max(24, Math.ceil(q * 8));
          for (let s = 0; s <= steps; s += 1) {
            const a = (G.TAU * s) / steps;
            const w = 1 + P.wobble * 0.15 * ctx.noise.n3(Math.cos(a) * 1.5 + i * 7, Math.sin(a) * 1.5, q * 0.2);
            pts.push([x + q * w * Math.cos(a), y + q * w * Math.sin(a)]);
          }
          rings.push(S(pts, q === P.spacing ? "accent" : "main", true));
        }
        out.push(...(P.merge ? G.clipPolys(rings, disks, false) : rings));
        disks.push(G.circlePts(x, y, maxR + P.spacing * 0.5, 64));
      }
      return out;
    },
  });

  G.register({
    id: "harmonograph",
    name: "Harmonograph",
    group: "Waves",
    about: "Two damped pendulums drawing one line. Damping 0 gives a Lissajous figure.",
    params: [
      { key: "ratio", label: "Frequency ratio", type: "num", min: 0, max: 6, step: 0.001, def: 0, hint: "0 = let the seed choose a near-whole ratio" },
      { key: "detune", label: "Detune", type: "num", min: 0, max: 0.05, step: 0.0005, def: 0.006 },
      { key: "damp", label: "Damping", type: "num", min: 0, max: 0.05, step: 0.0005, def: 0.004 },
      { key: "turns", label: "Length", type: "num", min: 5, max: 600, step: 1, def: 160 },
      { key: "size", label: "Size", type: "num", min: 0.2, max: 1, step: 0.01, def: 0.92 },
      { key: "rotary", label: "Rotary table", type: "num", min: 0, max: 1, step: 0.01, def: 0 },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const ratio = P.ratio || rng.pick([1, 1.5, 2, 3, 4 / 3, 5 / 4, 3 / 2, 5 / 3]);
      const f1 = 1;
      const f2 = ratio + P.detune;
      const f3 = ratio + rng.float(-1, 1) * P.detune;
      const f4 = 1 + P.detune * 0.5;
      const p = [rng.float(0, G.TAU), rng.float(0, G.TAU), rng.float(0, G.TAU), rng.float(0, G.TAU)];
      const ph = ctx.time * G.TAU * 0.25;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const ax = (r.w / 2) * P.size * 0.5;
      const ay = (r.h / 2) * P.size * 0.5;
      const pts = [];
      const T = P.turns * G.TAU;
      const steps = Math.min(40000, Math.ceil(P.turns * 120));
      for (let i = 0; i <= steps; i += 1) {
        const t = (T * i) / steps;
        const e = Math.exp(-P.damp * t);
        let x = ax * (Math.sin(f1 * t + p[0] + ph) + Math.sin(f2 * t + p[1])) * e;
        let y = ay * (Math.sin(f3 * t + p[2]) + Math.sin(f4 * t + p[3] + ph)) * e;
        if (P.rotary) {
          const a = t * P.rotary * 0.01;
          [x, y] = [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
        }
        pts.push([cx + x, cy + y]);
      }
      return [S(G.simplify(pts, 0.01), "main")];
    },
  });
})(window);
