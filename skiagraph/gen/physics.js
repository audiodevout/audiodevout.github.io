/** Generate physics modules: vector fields, field lines, trajectories, orbital chart, attractors, pendulum. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const { S } = G;

  /** Point charges with signs, placed by the seed. */
  function charges(rng, r, count, spread, balance) {
    const out = [];
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    for (let i = 0; i < count; i += 1) {
      const q = i === 0 ? 1 : rng.chance(balance) ? -1 : 1;
      out.push({ x: cx + rng.float(-0.5, 0.5) * r.w * spread, y: cy + rng.float(-0.5, 0.5) * r.h * spread, q: q * rng.float(0.6, 1.4) });
    }
    return out;
  }
  function eField(qs) {
    return (x, y) => {
      let ex = 0;
      let ey = 0;
      for (const c of qs) {
        const dx = x - c.x;
        const dy = y - c.y;
        const d2 = dx * dx + dy * dy + 0.02;
        const k = c.q / (d2 * Math.sqrt(d2));
        ex += k * dx;
        ey += k * dy;
      }
      return [ex, ey];
    };
  }
  function chargeMark(c, size) {
    const out = [G.circleS(c.x, c.y, size, "accent", 20), G.lineS(c.x - size * 0.55, c.y, c.x + size * 0.55, c.y, "accent")];
    if (c.q > 0) out.push(G.lineS(c.x, c.y - size * 0.55, c.x, c.y + size * 0.55, "accent"));
    return out;
  }

  // ---------------------------------------------------------------- vector field

  const FIELDS = [
    ["vortex", "Vortex"],
    ["dipole", "Dipole"],
    ["source", "Source and sink"],
    ["saddle", "Saddle"],
    ["curl", "Curl noise"],
    ["wind", "Wind"],
    ["charges", "Random charges"],
  ];
  function makeField(type, ctx, P) {
    const r = ctx.rect;
    const rng = ctx.rng.fork("field");
    const cx = r.x + r.w * (0.5 + rng.float(-0.15, 0.15));
    const cy = r.y + r.h * (0.5 + rng.float(-0.15, 0.15));
    const sc = Math.max(0.2, P.scale || 1);
    const t = ctx.time;
    switch (type) {
      case "vortex":
        return (x, y) => {
          const dx = x - cx;
          const dy = y - cy;
          const d = Math.hypot(dx, dy) + 0.5;
          return [-dy / d + dx * 0.08 * Math.sin(t * 6), dx / d + dy * 0.08 * Math.sin(t * 6)];
        };
      case "dipole":
        return eField([{ x: cx - r.w * 0.18, y: cy, q: 1 }, { x: cx + r.w * 0.18, y: cy, q: -1 }]);
      case "source":
        return eField([{ x: cx - r.w * 0.25, y: cy - r.h * 0.1, q: 1 }, { x: cx + r.w * 0.25, y: cy + r.h * 0.1, q: -0.7 }]);
      case "saddle":
        return (x, y) => [(x - cx) / r.w, -(y - cy) / r.h];
      case "curl":
        return (x, y) => {
          const e = 0.05;
          const f = (a, b) => ctx.noise.n3(a / (6 * sc), b / (6 * sc), t);
          return [(f(x, y + e) - f(x, y - e)) / (2 * e), -(f(x + e, y) - f(x - e, y)) / (2 * e)];
        };
      case "wind": {
        const a = rng.float(0, G.TAU);
        return (x, y) => {
          const n = ctx.noise.n3(x / (8 * sc), y / (8 * sc), t) * 1.6;
          return [Math.cos(a + n), Math.sin(a + n)];
        };
      }
      default:
        return eField(charges(rng, r, Math.max(2, P.charges | 0 || 3), 0.8, 0.5));
    }
  }

  G.register({
    id: "vectorfield",
    name: "Vector field",
    group: "Physics",
    about: "A grid of arrows showing the direction and strength of a field.",
    params: [
      { key: "field", label: "Field", type: "select", def: "dipole", options: FIELDS },
      { key: "spacing", label: "Arrow spacing", type: "num", min: 0.8, max: 8, step: 0.1, def: 2, unit: "mm" },
      { key: "length", label: "Arrow length", type: "num", min: 0.2, max: 2, step: 0.01, def: 0.8, hint: "In spacings" },
      { key: "byStrength", label: "Length follows strength", type: "bool", def: true },
      { key: "head", label: "Head", type: "num", min: 0, max: 1.5, step: 0.05, def: 0.4, unit: "mm" },
      { key: "jitter", label: "Jitter", type: "num", min: 0, max: 1, step: 0.01, def: 0 },
      { key: "scale", label: "Noise scale", type: "num", min: 0.2, max: 5, step: 0.05, def: 1 },
      { key: "charges", label: "Charges", type: "int", min: 2, max: 9, def: 3 },
      { key: "dots", label: "Dot at each tail", type: "bool", def: false },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const f = makeField(P.field, ctx, P);
      const sp = Math.max(0.5, P.spacing);
      const samples = [];
      let maxM = 1e-9;
      for (let y = r.y + sp / 2; y < r.y + r.h; y += sp) {
        for (let x = r.x + sp / 2; x < r.x + r.w; x += sp) {
          const jx = x + ctx.rng.float(-0.5, 0.5) * sp * P.jitter;
          const jy = y + ctx.rng.float(-0.5, 0.5) * sp * P.jitter;
          const [vx, vy] = f(jx, jy);
          const m = Math.hypot(vx, vy);
          samples.push([jx, jy, vx, vy, m]);
          maxM = Math.max(maxM, m);
        }
      }
      // Strength against the 90th percentile, so arrows next to a charge do not swamp the rest.
      const mags = samples.map((q) => q[4]).sort((a, b) => a - b);
      const ref = mags[Math.floor(mags.length * 0.9)] || maxM;
      const out = [];
      for (const [x, y, vx, vy, m] of samples) {
        if (m < 1e-12) continue;
        const s = P.byStrength ? 0.2 + 0.8 * Math.min(1, Math.sqrt(m / ref)) : 1;
        const L = sp * P.length * s;
        const ux = vx / m;
        const uy = vy / m;
        const x0 = x - (ux * L) / 2;
        const y0 = y - (uy * L) / 2;
        out.push(...G.arrowS(x0, y0, x0 + ux * L, y0 + uy * L, P.head, "main", "accent"));
        if (P.dots) out.push(G.circleS(x0, y0, 0.1, "detail", 6));
      }
      return out;
    },
  });

  // ---------------------------------------------------------------- field lines

  G.register({
    id: "fieldlines",
    name: "Charge field lines",
    group: "Physics",
    about: "Field lines leaving positive charges and landing on negative ones, with arrows and equipotentials.",
    params: [
      { key: "count", label: "Charges", type: "int", min: 1, max: 9, def: 4 },
      { key: "balance", label: "Negative share", type: "num", min: 0, max: 1, step: 0.01, def: 0.5 },
      { key: "spread", label: "Spread", type: "num", min: 0.1, max: 1.2, step: 0.01, def: 0.75 },
      { key: "lines", label: "Lines per charge", type: "int", min: 4, max: 64, def: 18 },
      { key: "arrows", label: "Arrows along lines", type: "num", min: 0, max: 20, step: 0.5, def: 6, unit: "mm", hint: "Spacing; 0 = none" },
      { key: "equi", label: "Equipotentials", type: "int", min: 0, max: 16, def: 5 },
      { key: "marks", label: "Mark charges", type: "bool", def: true },
      { key: "markR", label: "Charge size", type: "num", min: 0.3, max: 3, step: 0.05, def: 0.9, unit: "mm" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const qs = charges(ctx.rng, r, Math.max(1, P.count | 0), P.spread, P.balance);
      if (ctx.time) for (const [i, c] of qs.entries()) {
        const a = ctx.time * G.TAU * (i % 2 ? 1 : -1) * 0.15;
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        const dx = c.x - cx;
        const dy = c.y - cy;
        c.x = cx + dx * Math.cos(a) - dy * Math.sin(a);
        c.y = cy + dx * Math.sin(a) + dy * Math.cos(a);
      }
      const f = eField(qs);
      const out = [];
      const near = (x, y) => qs.some((c) => c.q < 0 && Math.hypot(x - c.x, y - c.y) < P.markR * 0.9);
      const starts = qs.some((c) => c.q > 0) ? qs.filter((c) => c.q > 0) : qs;
      const sign = qs.some((c) => c.q > 0) ? 1 : -1;
      for (const c of starts) {
        const n = Math.max(2, Math.round((P.lines | 0) * Math.abs(c.q)));
        for (let i = 0; i < n; i += 1) {
          const a = (G.TAU * (i + 0.5)) / n;
          const sx = c.x + Math.cos(a) * P.markR;
          const sy = c.y + Math.sin(a) * P.markR;
          const field = sign > 0 ? f : (x, y) => f(x, y).map((v) => -v);
          const pts = G.streamline(field, sx, sy, r, 0.12, 120, false, near);
          if (pts.length < 3) continue;
          const line = G.simplify(pts, 0.01);
          out.push(S(line, "main"));
          if (P.arrows > 0) {
            const along = G.resample(line, P.arrows);
            for (let j = 1; j < along.length; j += 1) {
              const [x, y] = along[j];
              const [px, py] = along[j - 1];
              const d = Math.hypot(x - px, y - py) || 1;
              const ux = ((x - px) / d) * sign;
              const uy = ((y - py) / d) * sign;
              const hs = 0.45;
              out.push(S([[x - ux * hs - uy * hs * 0.6, y - uy * hs + ux * hs * 0.6], [x, y], [x - ux * hs + uy * hs * 0.6, y - uy * hs - ux * hs * 0.6]], "accent"));
            }
          }
        }
      }
      if (P.equi > 0) {
        const V = (x, y) => {
          let s = 0;
          for (const c of qs) s += c.q / Math.sqrt((x - c.x) ** 2 + (y - c.y) ** 2 + 0.05);
          return Math.sign(s) * Math.log1p(Math.abs(s));
        };
        const lv = [];
        for (let i = 1; i <= P.equi; i += 1) lv.push(i * 0.22, -i * 0.22);
        for (const s of G.contours(V, r, 0.2, lv, "detail")) out.push(...G.dashPts(s.pts, 0.5, 0.35).map((p) => S(p, "detail")));
      }
      if (P.marks) for (const c of qs) out.push(...chargeMark(c, P.markR));
      return out;
    },
  });

  // ---------------------------------------------------------------- trajectories

  G.register({
    id: "trajectories",
    name: "Particle trajectories",
    group: "Physics",
    about: "Bodies pulling on each other (n-body) or projectiles under gravity, with dotted trails and velocity arrows.",
    params: [
      { key: "kind", label: "System", type: "select", def: "nbody", options: [["nbody", "N-body gravity"], ["projectile", "Projectiles"], ["brownian", "Brownian motion"]] },
      { key: "bodies", label: "Bodies", type: "int", min: 1, max: 24, def: 5 },
      { key: "steps", label: "Trail length", type: "int", min: 20, max: 4000, def: 900 },
      { key: "strength", label: "Gravity", type: "num", min: 0.05, max: 5, step: 0.05, def: 1 },
      { key: "trail", label: "Trail", type: "select", def: "mixed", options: [["line", "Lines"], ["dots", "Dotted"], ["dash", "Dashed"], ["mixed", "Mixed"]] },
      { key: "arrows", label: "Velocity arrows", type: "bool", def: true },
      { key: "markers", label: "Body markers", type: "bool", def: true },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const out = [];
      const paths = [];
      const ends = [];
      const N = Math.max(1, P.bodies | 0);
      const steps = Math.max(20, P.steps | 0);
      const skip = Math.floor(ctx.time * steps * 0.5);
      if (P.kind === "projectile") {
        const x0 = r.x + r.w * rng.float(0.05, 0.25);
        const y0 = r.y + r.h * rng.float(0.8, 0.95);
        for (let i = 0; i < N; i += 1) {
          const a = (-Math.PI / 2) * rng.float(0.2, 0.9);
          const v = rng.float(0.6, 1.2) * Math.sqrt(r.w * 0.3 * P.strength) * 2;
          let x = x0;
          let y = y0;
          let vx = v * Math.cos(a);
          let vy = v * Math.sin(a);
          const pts = [[x, y]];
          const dt = 0.02;
          for (let s = 0; s < steps && y <= r.y + r.h && x < r.x + r.w * 1.1; s += 1) {
            vy += P.strength * 9.8 * dt * 0.3;
            vx *= 0.999;
            x += vx * dt;
            y += vy * dt;
            pts.push([x, y]);
          }
          paths.push(pts);
          ends.push([x, y, vx, vy]);
        }
      } else if (P.kind === "brownian") {
        for (let i = 0; i < N; i += 1) {
          let x = cx + rng.float(-0.3, 0.3) * r.w;
          let y = cy + rng.float(-0.3, 0.3) * r.h;
          const pts = [[x, y]];
          let vx = 0;
          let vy = 0;
          for (let s = 0; s < steps; s += 1) {
            vx = vx * 0.6 + rng.gauss(0, 0.25) * P.strength;
            vy = vy * 0.6 + rng.gauss(0, 0.25) * P.strength;
            x += vx;
            y += vy;
            pts.push([x, y]);
          }
          paths.push(pts);
          ends.push([x, y, vx, vy]);
        }
      } else {
        const b = [];
        const sun = rng.chance(0.6);
        for (let i = 0; i < N; i += 1) {
          if (i === 0 && sun) {
            b.push({ x: cx, y: cy, vx: 0, vy: 0, m: 30, pts: [] });
            continue;
          }
          const ang = rng.float(0, G.TAU);
          const d = rng.float(0.15, 0.45) * Math.min(r.w, r.h);
          const sp = Math.sqrt(((sun ? 30 : 6) * P.strength) / d) * rng.float(0.7, 1.15);
          b.push({ x: cx + d * Math.cos(ang), y: cy + d * Math.sin(ang), vx: -Math.sin(ang) * sp, vy: Math.cos(ang) * sp, m: rng.float(0.3, 3), pts: [] });
        }
        const dt = 0.03;
        for (let s = 0; s < steps + skip; s += 1) {
          for (const p of b) {
            let ax = 0;
            let ay = 0;
            for (const q of b) {
              if (q === p) continue;
              const dx = q.x - p.x;
              const dy = q.y - p.y;
              const d2 = dx * dx + dy * dy + 0.4;
              const k = (P.strength * q.m) / (d2 * Math.sqrt(d2));
              ax += k * dx;
              ay += k * dy;
            }
            p.vx += ax * dt;
            p.vy += ay * dt;
          }
          for (const p of b) {
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (s >= skip) p.pts.push([p.x, p.y]);
          }
        }
        for (const p of b) {
          paths.push(p.pts);
          ends.push([p.x, p.y, p.vx, p.vy, p.m]);
        }
      }
      paths.forEach((pts, i) => {
        if (pts.length < 2) return;
        const line = G.simplify(pts, 0.01);
        const style = P.trail === "mixed" ? ["line", "dots", "dash"][i % 3] : P.trail;
        if (style === "dots") out.push(...G.dotsAlong(line, 0.6, 0.08, "detail"));
        else if (style === "dash") out.push(...G.dashPts(line, 0.6, 0.4).map((p) => S(p, "main")));
        else out.push(S(line, "main"));
      });
      for (const [x, y, vx, vy, m] of ends) {
        if (P.markers) out.push(G.circleS(x, y, 0.25 + Math.min(1.2, (m || 1) * 0.12), "accent", 16));
        if (P.arrows) {
          const v = Math.hypot(vx, vy) || 1;
          const L = Math.min(4, 1 + v * 0.4);
          out.push(...G.arrowS(x, y, x + (vx / v) * L, y + (vy / v) * L, 0.45, "accent"));
        }
      }
      return out;
    },
  });

  // ---------------------------------------------------------------- orbital chart

  G.register({
    id: "orbital",
    name: "Orbital chart",
    group: "Physics",
    about: "A star-chart HUD: ellipse orbits, dotted rings, a tilted ruled grid with numbers, bodies and a data box. Motion moves the bodies.",
    params: [
      { key: "orbits", label: "Orbits", type: "int", min: 1, max: 12, def: 5 },
      { key: "tilt", label: "Orbit tilt", type: "num", min: 0, max: 0.95, step: 0.01, def: 0.55 },
      { key: "turn", label: "Grid angle", type: "num", min: -90, max: 90, step: 1, def: 18, unit: "°" },
      { key: "gridMm", label: "Grid spacing", type: "num", min: 0, max: 12, step: 0.1, def: 5, unit: "mm", hint: "0 = no grid" },
      { key: "numbers", label: "Tick numbers", type: "bool", def: true },
      { key: "dotted", label: "Dotted share", type: "num", min: 0, max: 1, step: 0.01, def: 0.4 },
      { key: "flare", label: "Star rays", type: "int", min: 0, max: 24, def: 8 },
      { key: "trail", label: "Comet trail", type: "bool", def: true },
      { key: "box", label: "Data box", type: "bool", def: true },
      { key: "label", label: "Box label", type: "text", def: "pattern probe" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const out = [];
      const cx = r.x + r.w * rng.float(0.35, 0.65);
      const cy = r.y + r.h * rng.float(0.35, 0.6);
      const ang = ((P.turn || 0) * Math.PI) / 180;
      const R = Math.hypot(r.w, r.h);
      // Ruled grid at an angle, numbers along one axis.
      if (P.gridMm > 0) {
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        for (let i = -Math.ceil(R / P.gridMm); i <= Math.ceil(R / P.gridMm); i += 1) {
          const d = i * P.gridMm;
          out.push(G.lineS(cx + d * c - R * -s, cy + d * s - R * c, cx + d * c + R * -s, cy + d * s + R * c, "grid"));
          out.push(G.lineS(cx - d * s - R * c, cy + d * c - R * s, cx - d * s + R * c, cy + d * c + R * s, "grid"));
          if (P.numbers && i % 2 === 0 && G.textStrokes) {
            const tx = cx + d * c - (r.h * 0.42) * -s;
            const ty = cy + d * s - (r.h * 0.42) * c;
            out.push(...G.textStrokes(String(Math.round(300 + i * 15 + rng.int(0, 2) * 5)), { x: tx, y: ty, size: 0.7, angle: (ang * 180) / Math.PI, font: "mono", role: "grid" }));
          }
        }
      }
      // Orbits
      const n = Math.max(1, P.orbits | 0);
      const rot0 = rng.float(-0.4, 0.4);
      for (let i = 0; i < n; i += 1) {
        const a = Math.min(r.w, r.h) * (0.12 + (0.55 * (i + 1)) / n) * rng.float(0.85, 1.1);
        const b = a * (1 - P.tilt) * rng.float(0.9, 1.1);
        const rot = rot0 + rng.float(-0.12, 0.12);
        const pts = G.ellipsePts(cx, cy, a, b, rot, 160);
        if (rng.chance(P.dotted)) out.push(...G.dotsAlong(pts, 0.55, 0.07, "detail"));
        else out.push(S(pts, "main", true));
        // Bodies ride the orbit; motion advances them by their own period.
        const bodies = rng.int(0, 2);
        for (let j = 0; j < bodies; j += 1) {
          const period = Math.sqrt(a * a * a) * 0.05;
          const th = rng.float(0, G.TAU) + (ctx.time * G.TAU) / Math.max(0.3, period);
          const x = a * Math.cos(th);
          const y = b * Math.sin(th);
          const px = cx + x * Math.cos(rot) - y * Math.sin(rot);
          const py = cy + x * Math.sin(rot) + y * Math.cos(rot);
          const hollow = rng.chance(0.5);
          out.push(G.circleS(px, py, rng.float(0.2, 0.45), hollow ? "accent" : "main", 14));
          if (!hollow) out.push(...G.hatch([G.circlePts(px, py, 0.4, 14)], 0.12, 0, "accent"));
        }
      }
      // Star with rays
      out.push(G.circleS(cx, cy, 0.6, "accent", 20), G.circleS(cx, cy, 1.1, "detail", 24));
      for (let i = 0; i < (P.flare | 0); i += 1) {
        const a = (G.TAU * i) / P.flare + rng.float(-0.05, 0.05);
        const L = (i % 2 ? 2 : 4.5) * rng.float(0.7, 1.3);
        out.push(G.lineS(cx + 1.3 * Math.cos(a), cy + 1.3 * Math.sin(a), cx + (1.3 + L) * Math.cos(a), cy + (1.3 + L) * Math.sin(a), "accent"));
      }
      // Comet: a row of small marks along a straight path
      if (P.trail) {
        const a = rng.float(-0.4, 0.4);
        const x0 = cx + 2;
        for (let i = 0; i < 9; i += 1) {
          const x = x0 + i * 1.6;
          const y = cy + (x - cx) * Math.tan(a);
          out.push(S([[x, y - 0.35], [x + 0.25, y], [x, y + 0.35]], "accent"));
        }
        out.push(G.lineS(r.x, cy - (cx - r.x) * Math.tan(a), r.x + r.w, cy + (r.x + r.w - cx) * Math.tan(a), "detail"));
      }
      if (P.box && G.textStrokes) {
        const bw = Math.min(10, r.w * 0.3);
        const bh = 6;
        const bx = r.x + r.w * rng.float(0.35, 0.6);
        const by = r.y + 1;
        out.push(S(G.rectPts(bx, by, bw, bh), "grid", true));
        out.push(...G.textStrokes(String(P.label || ""), { x: bx + 0.6, y: by + 0.6, size: 0.7, font: "mono", role: "text" }));
        out.push(...G.textStrokes(`- ${rng.int(10, 99)}kt  ΔT ${rng.float(0, 9).toFixed(1)}`, { x: bx + 0.6, y: by + 2, size: 0.6, font: "mono", role: "text" }));
        const wave = [];
        for (let i = 0; i <= 60; i += 1) {
          const u = i / 60;
          wave.push([bx + 0.6 + u * (bw - 1.2), by + 4.6 + Math.sin(u * 40 + rng.next()) * 0.4 * rng.float(0.3, 1)]);
        }
        out.push(S(wave, "text"));
      }
      return out;
    },
  });

  // ---------------------------------------------------------------- attractors

  const ATTRACTORS = {
    lorenz: { dt: 0.006, f: ([x, y, z]) => [10 * (y - x), x * (28 - z) - y, x * y - (8 / 3) * z], init: [0.1, 0, 0] },
    rossler: { dt: 0.02, f: ([x, y, z]) => [-y - z, x + 0.2 * y, 0.2 + z * (x - 5.7)], init: [0.1, 0, 0] },
    aizawa: {
      dt: 0.01,
      f: ([x, y, z]) => [(z - 0.7) * x - 3.5 * y, 3.5 * x + (z - 0.7) * y, 0.6 + 0.95 * z - (z * z * z) / 3 - (x * x + y * y) * (1 + 0.25 * z) + 0.1 * z * x * x * x],
      init: [0.1, 0, 0],
    },
    thomas: { dt: 0.05, f: ([x, y, z]) => [Math.sin(y) - 0.208186 * x, Math.sin(z) - 0.208186 * y, Math.sin(x) - 0.208186 * z], init: [0.1, 0, 0] },
    halvorsen: { dt: 0.006, f: ([x, y, z]) => [-1.4 * x - 4 * y - 4 * z - y * y, -1.4 * y - 4 * z - 4 * x - z * z, -1.4 * z - 4 * x - 4 * y - x * x], init: [-1.48, -1.51, 2.04] },
  };

  G.register({
    id: "attractor",
    name: "Strange attractor",
    group: "Physics",
    about: "A chaotic system traced as one line and turned in 3D. Clifford draws as a cloud of dots.",
    params: [
      { key: "kind", label: "System", type: "select", def: "lorenz", options: [["lorenz", "Lorenz"], ["rossler", "Rössler"], ["aizawa", "Aizawa"], ["thomas", "Thomas"], ["halvorsen", "Halvorsen"], ["clifford", "Clifford (dots)"]] },
      { key: "steps", label: "Length", type: "int", min: 200, max: 60000, def: 9000 },
      { key: "yaw", label: "Turn", type: "num", min: -180, max: 180, step: 1, def: 0, unit: "°" },
      { key: "pitch", label: "Tilt", type: "num", min: -90, max: 90, step: 1, def: 10, unit: "°" },
      { key: "size", label: "Size", type: "num", min: 0.2, max: 1.2, step: 0.01, def: 0.9 },
      { key: "strands", label: "Strands", type: "int", min: 1, max: 6, def: 1, hint: "Start points nudged apart by the seed" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const out = [];
      if (P.kind === "clifford") {
        const a = rng.float(-2, 2);
        const b = rng.float(-2, 2);
        const c = rng.float(-1.5, 1.5);
        const d = rng.float(-1.5, 1.5);
        let x = 0.1;
        let y = 0.1;
        const pts = [];
        for (let i = 0; i < Math.min(P.steps, 6000); i += 1) {
          const nx = Math.sin(a * y) + c * Math.cos(a * x);
          const ny = Math.sin(b * x) + d * Math.cos(b * y);
          x = nx;
          y = ny;
          if (i > 20) pts.push([x, y]);
        }
        const bb = G.bounds([pts]);
        const k = (Math.min(r.w / bb.w, r.h / bb.h) || 1) * P.size;
        for (const [px, py] of pts) {
          const X = r.x + r.w / 2 + (px - bb.x - bb.w / 2) * k;
          const Y = r.y + r.h / 2 + (py - bb.y - bb.h / 2) * k;
          out.push(G.lineS(X, Y, X + 0.05, Y + 0.05, "main"));
        }
        return out;
      }
      const sys = ATTRACTORS[P.kind] || ATTRACTORS.lorenz;
      const yaw = ((P.yaw + ctx.time * 90) * Math.PI) / 180;
      const pitch = (P.pitch * Math.PI) / 180;
      const lines = [];
      for (let sidx = 0; sidx < Math.max(1, P.strands | 0); sidx += 1) {
        let p = sys.init.map((v) => v + rng.float(-0.5, 0.5) * (sidx ? 1 : 0.01));
        const pts = [];
        for (let i = 0; i < P.steps; i += 1) {
          // RK4
          const f = sys.f;
          const h = sys.dt;
          const k1 = f(p);
          const k2 = f(p.map((v, j) => v + (h / 2) * k1[j]));
          const k3 = f(p.map((v, j) => v + (h / 2) * k2[j]));
          const k4 = f(p.map((v, j) => v + h * k3[j]));
          p = p.map((v, j) => v + (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
          if (!p.every(Number.isFinite)) break;
          if (i < 100) continue;
          const [x, y, z] = p;
          const X = x * Math.cos(yaw) - y * Math.sin(yaw);
          const Y0 = x * Math.sin(yaw) + y * Math.cos(yaw);
          const Y = Y0 * Math.sin(pitch) - z * Math.cos(pitch);
          pts.push([X, Y]);
        }
        lines.push(pts);
      }
      const bb = G.bounds(lines);
      const k = (Math.min(r.w / (bb.w || 1), r.h / (bb.h || 1)) || 1) * P.size;
      lines.forEach((pts, i) => {
        const mm = pts.map(([x, y]) => [r.x + r.w / 2 + (x - bb.x - bb.w / 2) * k, r.y + r.h / 2 + (y - bb.y - bb.h / 2) * k]);
        out.push(S(G.simplify(mm, 0.008), i ? "detail" : "main"));
      });
      return out;
    },
  });

  // ---------------------------------------------------------------- double pendulum

  G.register({
    id: "pendulum",
    name: "Double pendulum",
    group: "Physics",
    about: "The tip of a double pendulum, or its phase portrait. Tiny changes in the seed give a new path.",
    params: [
      { key: "view", label: "Draw", type: "select", def: "tip", options: [["tip", "Tip path"], ["phase", "Phase portrait"], ["both", "Path with arms"]] },
      { key: "steps", label: "Length", type: "int", min: 100, max: 30000, def: 6000 },
      { key: "energy", label: "Start angle", type: "num", min: 0.1, max: 3.1, step: 0.01, def: 2.2, unit: "rad" },
      { key: "ratio", label: "Arm ratio", type: "num", min: 0.2, max: 2, step: 0.01, def: 1 },
      { key: "damp", label: "Friction", type: "num", min: 0, max: 0.001, step: 0.00001, def: 0.00002 },
      { key: "copies", label: "Ghosts", type: "int", min: 1, max: 6, def: 1, hint: "Pendulums started a hair apart" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const out = [];
      const l1 = 1;
      const l2 = P.ratio;
      const g = 9.81;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const scale = (Math.min(r.w, r.h) / 2 / (l1 + l2)) * 0.95;
      const ox = cx;
      const oy = P.view === "phase" ? cy : cy;
      const base1 = P.energy + rng.float(-0.3, 0.3);
      const base2 = P.energy * rng.float(0.5, 1.2);
      for (let c = 0; c < Math.max(1, P.copies | 0); c += 1) {
        let a1 = base1 + c * 1e-3;
        let a2 = base2;
        let w1 = 0;
        let w2 = 0;
        const pts = [];
        const dt = 0.004;
        for (let i = 0; i < P.steps; i += 1) {
          const d = a1 - a2;
          const den = 3 - Math.cos(2 * d);
          const al1 = (-g * 3 * Math.sin(a1) - g * Math.sin(a1 - 2 * a2) - 2 * Math.sin(d) * (w2 * w2 * l2 + w1 * w1 * l1 * Math.cos(d))) / (l1 * den);
          const al2 = (2 * Math.sin(d) * (w1 * w1 * l1 * 2 + g * 2 * Math.cos(a1) + w2 * w2 * l2 * Math.cos(d))) / (l2 * den);
          w1 = (w1 + al1 * dt) * (1 - P.damp);
          w2 = (w2 + al2 * dt) * (1 - P.damp);
          a1 += w1 * dt;
          a2 += w2 * dt;
          if (P.view === "phase") {
            const k = Math.min(r.w, r.h) / 2 / Math.PI;
            const wrap = (v) => ((((v + Math.PI) % G.TAU) + G.TAU) % G.TAU) - Math.PI;
            pts.push([cx + wrap(a1) * k, cy + wrap(a2) * k]);
          } else {
            const x1 = ox + l1 * scale * Math.sin(a1);
            const y1 = oy + l1 * scale * Math.cos(a1);
            pts.push([x1 + l2 * scale * Math.sin(a2), y1 + l2 * scale * Math.cos(a2)]);
          }
        }
        if (P.view === "phase") {
          // Break the line where the angle wraps.
          let run = [pts[0]];
          for (let i = 1; i < pts.length; i += 1) {
            if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > 3) {
              if (run.length > 1) out.push(S(G.simplify(run, 0.01), c ? "detail" : "main"));
              run = [];
            }
            run.push(pts[i]);
          }
          if (run.length > 1) out.push(S(G.simplify(run, 0.01), c ? "detail" : "main"));
        } else out.push(S(G.simplify(pts, 0.01), c ? "detail" : "main"));
        if (P.view === "both" && c === 0) {
          const x1 = ox + l1 * scale * Math.sin(a1);
          const y1 = oy + l1 * scale * Math.cos(a1);
          const x2 = x1 + l2 * scale * Math.sin(a2);
          const y2 = y1 + l2 * scale * Math.cos(a2);
          out.push(S([[ox, oy], [x1, y1], [x2, y2]], "accent"), G.circleS(ox, oy, 0.3, "accent", 10), G.circleS(x1, y1, 0.5, "accent", 12), G.circleS(x2, y2, 0.6, "accent", 12));
        }
      }
      if (P.view === "phase") out.push(G.lineS(r.x, cy, r.x + r.w, cy, "grid"), G.lineS(cx, r.y, cx, r.y + r.h, "grid"));
      return out;
    },
  });
})(window);
