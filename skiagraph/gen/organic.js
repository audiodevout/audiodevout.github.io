/** Generate organic modules: spine (ribbed sweep) and flow-field lines. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const { S } = G;

  function curve3d(kind, rng, n) {
    const pts = [];
    const a = rng.float(0.8, 1.6);
    const b = rng.float(1.5, 3);
    let walk = [0, 0, 0];
    let dir = [1, 0, 0];
    for (let i = 0; i < n; i += 1) {
      const t = (i / (n - 1)) * G.TAU;
      if (kind === "knot") pts.push([Math.sin(t) + 2 * Math.sin(2 * t), Math.cos(t) - 2 * Math.cos(2 * t), -Math.sin(3 * t) * a]);
      else if (kind === "spiral") {
        const u = t * b;
        pts.push([Math.cos(u) * (1 + i / n), Math.sin(u) * (1 + i / n), (i / n) * 4 - 2]);
      } else if (kind === "wave") pts.push([t - Math.PI, Math.sin(t * b) * a * 0.8, Math.cos(t * b * 0.5) * a]);
      else {
        dir = dir.map((v) => v + rng.gauss(0, 0.25));
        const m = Math.hypot(...dir) || 1;
        dir = dir.map((v) => v / m);
        walk = walk.map((v, j) => v + dir[j] * 0.12);
        pts.push(walk.slice());
      }
    }
    if (kind === "knot") pts.push(pts[0].slice());
    return pts;
  }

  G.register({
    id: "spine",
    name: "Spine",
    group: "Organic",
    about: "A swept 3D curve with ribs at even steps, like vertebrae. Ribs in front go on Main, ribs behind on Detail.",
    params: [
      { key: "curve", label: "Curve", type: "select", def: "knot", options: [["knot", "Trefoil knot"], ["spiral", "Spiral"], ["wave", "Wave"], ["walk", "Wander (seed)"]] },
      { key: "ribs", label: "Ribs", type: "int", min: 8, max: 400, def: 110 },
      { key: "ribLen", label: "Rib length", type: "num", min: 0.3, max: 8, step: 0.05, def: 2.2, unit: "mm" },
      { key: "taper", label: "Taper", type: "num", min: 0, max: 1, step: 0.01, def: 0.6 },
      { key: "curl", label: "Rib curl", type: "num", min: -1.5, max: 1.5, step: 0.01, def: 0.6 },
      { key: "sides", label: "Both sides", type: "bool", def: true },
      { key: "backbone", label: "Backbone lines", type: "int", min: 0, max: 3, def: 2 },
      { key: "yaw", label: "Turn", type: "num", min: -180, max: 180, step: 1, def: 25, unit: "°" },
      { key: "pitch", label: "Tilt", type: "num", min: -90, max: 90, step: 1, def: 35, unit: "°" },
      { key: "size", label: "Size", type: "num", min: 0.2, max: 1.4, step: 0.01, def: 0.9 },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const c3 = curve3d(P.curve, rng.fork("curve"), 600);
      const yaw = ((P.yaw + ctx.time * 60) * Math.PI) / 180;
      const pit = (P.pitch * Math.PI) / 180;
      const proj = ([x, y, z]) => {
        const X = x * Math.cos(yaw) - z * Math.sin(yaw);
        const Z0 = x * Math.sin(yaw) + z * Math.cos(yaw);
        const Y = y * Math.cos(pit) - Z0 * Math.sin(pit);
        const Z = y * Math.sin(pit) + Z0 * Math.cos(pit);
        return [X, Y, Z];
      };
      const p2 = c3.map(proj);
      const bb = G.bounds([p2.map((p) => [p[0], p[1]])]);
      const k = Math.min(r.w / (bb.w || 1), r.h / (bb.h || 1)) * P.size * 0.82;
      const zr = Math.max(1e-6, Math.max(...p2.map((p) => p[2])) - Math.min(...p2.map((p) => p[2])));
      const zmin = Math.min(...p2.map((p) => p[2]));
      const mm = p2.map(([x, y, z]) => [r.x + r.w / 2 + (x - bb.x - bb.w / 2) * k, r.y + r.h / 2 + (y - bb.y - bb.h / 2) * k, (z - zmin) / zr]);
      const out = [];
      const nb = P.backbone | 0;
      for (let j = 0; j < nb; j += 1) {
        const off = nb === 1 ? 0 : (j / (nb - 1) - 0.5) * 0.5;
        const line = [];
        for (let i = 1; i < mm.length; i += 1) {
          const [x, y] = mm[i];
          const [px, py] = mm[i - 1];
          const d = Math.hypot(x - px, y - py) || 1;
          line.push([x - ((y - py) / d) * off, y + ((x - px) / d) * off]);
        }
        out.push(S(G.simplify(line, 0.01), "accent"));
      }
      const R = Math.max(8, P.ribs | 0);
      for (let q = 0; q < R; q += 1) {
        const i = Math.min(mm.length - 2, Math.floor(((q + 0.5) / R) * (mm.length - 1)));
        const [x, y, z] = mm[i];
        const [nx, ny] = mm[i + 1];
        const d = Math.hypot(nx - x, ny - y) || 1;
        const tx = (nx - x) / d;
        const ty = (ny - y) / d;
        const u = q / (R - 1);
        const taper = 1 - P.taper * Math.abs(u * 2 - 1) ** 1.5;
        const L = P.ribLen * taper * (0.55 + 0.45 * z) * (0.85 + 0.3 * Math.sin(u * 37));
        const role = z > 0.5 ? "main" : "detail";
        for (const side of P.sides ? [1, -1] : [1]) {
          const pts = [];
          for (let s = 0; s <= 8; s += 1) {
            const v = s / 8;
            const nxv = -ty * side;
            const nyv = tx * side;
            pts.push([x + nxv * v * L + tx * P.curl * v * v * L, y + nyv * v * L + ty * P.curl * v * v * L]);
          }
          out.push(S(pts, role));
        }
      }
      return out;
    },
  });

  G.register({
    id: "flowfield",
    name: "Flow-field lines",
    group: "Organic",
    about: "Evenly spaced lines that follow a noise field, like hair, wind or water.",
    params: [
      { key: "count", label: "Lines", type: "int", min: 10, max: 3000, def: 500 },
      { key: "sep", label: "Separation", type: "num", min: 0.15, max: 4, step: 0.05, def: 0.45, unit: "mm" },
      { key: "length", label: "Longest", type: "num", min: 1, max: 120, step: 0.5, def: 30, unit: "mm" },
      { key: "minLen", label: "Shortest", type: "num", min: 0, max: 20, step: 0.1, def: 2, unit: "mm" },
      { key: "scale", label: "Noise scale", type: "num", min: 1, max: 60, step: 0.5, def: 9, unit: "mm" },
      { key: "turn", label: "Turbulence", type: "num", min: 0.2, max: 8, step: 0.05, def: 2.2 },
      { key: "octaves", label: "Octaves", type: "int", min: 1, max: 5, def: 2 },
      { key: "mode", label: "Field", type: "select", def: "angle", options: [["angle", "Angle noise"], ["curl", "Curl noise"], ["swirl", "Swirl"]] },
      { key: "accent", label: "Accent share", type: "num", min: 0, max: 1, step: 0.01, def: 0.1 },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const rng = ctx.rng;
      const nz = ctx.noise;
      const sc = Math.max(0.5, P.scale);
      const z = ctx.time;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      let field;
      if (P.mode === "curl") {
        field = (x, y) => {
          const e = 0.05;
          const f = (a, b) => nz.fbm(a / sc, b / sc, z, P.octaves);
          return [(f(x, y + e) - f(x, y - e)) / (2 * e), -(f(x + e, y) - f(x - e, y)) / (2 * e)];
        };
      } else if (P.mode === "swirl") {
        field = (x, y) => {
          const a = Math.atan2(y - cy, x - cx) + Math.PI / 2 + nz.fbm(x / sc, y / sc, z, P.octaves) * P.turn;
          return [Math.cos(a), Math.sin(a)];
        };
      } else {
        field = (x, y) => {
          const a = nz.fbm(x / sc, y / sc, z, P.octaves) * P.turn * Math.PI;
          return [Math.cos(a), Math.sin(a)];
        };
      }
      // Occupancy grid keeps lines apart (a light Jobard–Lefer).
      const cs = P.sep;
      const gw = Math.ceil(r.w / cs) + 1;
      const gh = Math.ceil(r.h / cs) + 1;
      const occ = new Uint8Array(gw * gh);
      const cell = (x, y) => [Math.floor((x - r.x) / cs), Math.floor((y - r.y) / cs)];
      const busy = (x, y) => {
        const [i, j] = cell(x, y);
        if (i < 0 || j < 0 || i >= gw || j >= gh) return true;
        return occ[j * gw + i] === 1;
      };
      const out = [];
      const step = Math.max(0.05, cs * 0.4);
      for (let n = 0; n < (P.count | 0) * 3 && out.length < P.count; n += 1) {
        const sx = rng.float(r.x, r.x + r.w);
        const sy = rng.float(r.y, r.y + r.h);
        if (busy(sx, sy)) continue;
        const trace = (sgn) => {
          const pts = [];
          let x = sx;
          let y = sy;
          for (let len = 0; len < P.length / 2; len += step) {
            const [vx, vy] = field(x, y);
            const m = Math.hypot(vx, vy) || 1;
            x += ((sgn * vx) / m) * step;
            y += ((sgn * vy) / m) * step;
            if (busy(x, y)) break;
            pts.push([x, y]);
          }
          return pts;
        };
        const line = trace(-1).reverse().concat([[sx, sy]], trace(1));
        if (G.polyLen(line) < P.minLen || line.length < 2) continue;
        for (const [x, y] of line) {
          const [i, j] = cell(x, y);
          if (i >= 0 && j >= 0 && i < gw && j < gh) occ[j * gw + i] = 1;
        }
        out.push(S(G.simplify(line, 0.01), rng.chance(P.accent) ? "accent" : "main"));
      }
      return out;
    },
  });
})(window);
