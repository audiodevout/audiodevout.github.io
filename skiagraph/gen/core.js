/**
 * Generate core: seeded randomness, noise, a small millimetre geometry kit, the module
 * registry, slide sequencing and colour layers. Modules live in the other gen/*.js files and
 * call Gen.register(); nothing here knows about any particular generator.
 *
 * A module draws strokes { pts: [[x, y], …], closed, role } inside ctx.rect (mm, y down).
 * Roles (main, accent, detail, grid, text, cut) map to colour layers, one laser power each.
 */
(function (global) {
  "use strict";

  // ---------------------------------------------------------------- random

  function hashStr(s) {
    let h = 2166136261;
    s = String(s);
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /** Mix any number of numbers / strings into one 32-bit seed. */
  function mix(...parts) {
    let h = 0x9e3779b9;
    for (const p of parts) {
      const v = typeof p === "number" && Number.isFinite(p) ? (p * 2654435761) >>> 0 : hashStr(p);
      h ^= v + 0x9e3779b9 + (h << 6) + (h >>> 2);
      h >>>= 0;
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Rng {
    constructor(seed) {
      this.seed = seed >>> 0;
      this.next = mulberry32(this.seed);
    }
    float(a = 0, b = 1) {
      return a + (b - a) * this.next();
    }
    int(a, b) {
      return Math.floor(a + (b - a + 1) * this.next());
    }
    pick(arr) {
      return arr[Math.floor(this.next() * arr.length) % arr.length];
    }
    chance(p) {
      return this.next() < p;
    }
    sign() {
      return this.next() < 0.5 ? -1 : 1;
    }
    gauss(m = 0, s = 1) {
      const u = Math.max(1e-12, this.next());
      const v = this.next();
      return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    }
    shuffle(arr) {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i -= 1) {
        const j = Math.floor(this.next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    }
    /** An independent stream for a sub-task, so adding draws elsewhere does not shift it. */
    fork(tag) {
      return new Rng(mix(this.seed, tag));
    }
  }

  // ---------------------------------------------------------------- noise (seeded Perlin, 3D)

  function makeNoise(seed) {
    const rng = new Rng(mix(seed, "noise"));
    const perm = new Uint8Array(512);
    const p = rng.shuffle(Array.from({ length: 256 }, (_, i) => i));
    for (let i = 0; i < 512; i += 1) perm[i] = p[i & 255];
    const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
    const lerp = (a, b, t) => a + (b - a) * t;
    const grad = (h, x, y, z) => {
      const g = h & 15;
      const u = g < 8 ? x : y;
      const v = g < 4 ? y : g === 12 || g === 14 ? x : z;
      return ((g & 1) ? -u : u) + ((g & 2) ? -v : v);
    };
    function n3(x, y, z = 0) {
      const X = Math.floor(x) & 255;
      const Y = Math.floor(y) & 255;
      const Z = Math.floor(z) & 255;
      x -= Math.floor(x);
      y -= Math.floor(y);
      z -= Math.floor(z);
      const u = fade(x);
      const v = fade(y);
      const w = fade(z);
      const A = perm[X] + Y;
      const AA = perm[A] + Z;
      const AB = perm[A + 1] + Z;
      const B = perm[X + 1] + Y;
      const BA = perm[B] + Z;
      const BB = perm[B + 1] + Z;
      return lerp(
        lerp(lerp(grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z), u), lerp(grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z), u), v),
        lerp(lerp(grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1), u), lerp(grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1), u), v),
        w
      );
    }
    function fbm(x, y, z = 0, oct = 4) {
      let a = 0.5;
      let f = 1;
      let s = 0;
      let norm = 0;
      for (let i = 0; i < oct; i += 1) {
        s += a * n3(x * f, y * f, z * f);
        norm += a;
        a *= 0.5;
        f *= 2;
      }
      return s / norm;
    }
    return { n3, fbm };
  }

  // ---------------------------------------------------------------- geometry kit (mm)

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  function S(pts, role, closed) {
    return { pts, role: role || "main", closed: !!closed };
  }

  function lineS(x0, y0, x1, y1, role) {
    return S([[x0, y0], [x1, y1]], role);
  }

  function circlePts(cx, cy, r, steps) {
    steps = steps || Math.max(12, Math.min(160, Math.ceil(r * 10)));
    const pts = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = (TAU * i) / steps;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  function circleS(cx, cy, r, role, steps) {
    return S(circlePts(cx, cy, r, steps), role, true);
  }

  function ellipsePts(cx, cy, rx, ry, rot, steps, a0 = 0, a1 = TAU) {
    steps = steps || Math.max(16, Math.min(200, Math.ceil(Math.max(rx, ry) * 10)));
    const c = Math.cos(rot || 0);
    const s = Math.sin(rot || 0);
    const pts = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = a0 + ((a1 - a0) * i) / steps;
      const x = rx * Math.cos(a);
      const y = ry * Math.sin(a);
      pts.push([cx + x * c - y * s, cy + x * s + y * c]);
    }
    return pts;
  }

  function arcPts(cx, cy, r, a0, a1, steps) {
    steps = steps || Math.max(6, Math.ceil(Math.abs(a1 - a0) * r * 4));
    const pts = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = a0 + ((a1 - a0) * i) / steps;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  function rectPts(x, y, w, h) {
    return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
  }

  function ngonPts(cx, cy, r, n, rot) {
    const pts = [];
    for (let i = 0; i <= n; i += 1) {
      const a = (rot || 0) + (TAU * i) / n;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  /** Shaft plus an open V head at (x1, y1). */
  function arrowS(x0, y0, x1, y1, head, role, headRole) {
    const out = [lineS(x0, y0, x1, y1, role)];
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < 1e-6) return out;
    const hl = Math.min(head, len * 0.6);
    const a = Math.atan2(y1 - y0, x1 - x0);
    const spread = 0.45;
    out.push(
      S(
        [
          [x1 - hl * Math.cos(a - spread), y1 - hl * Math.sin(a - spread)],
          [x1, y1],
          [x1 - hl * Math.cos(a + spread), y1 - hl * Math.sin(a + spread)],
        ],
        headRole || role
      )
    );
    return out;
  }

  function polyLen(pts) {
    let s = 0;
    for (let i = 1; i < pts.length; i += 1) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return s;
  }

  /** Split a polyline into dashes (on, off in mm). */
  function dashPts(pts, on, off) {
    const out = [];
    let cur = [pts[0]];
    let drawing = true;
    let left = on;
    for (let i = 1; i < pts.length; i += 1) {
      let [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      let seg = Math.hypot(bx - ax, by - ay);
      while (seg > 1e-9) {
        const step = Math.min(seg, left);
        const t = step / seg;
        const nx = ax + (bx - ax) * t;
        const ny = ay + (by - ay) * t;
        if (drawing) cur.push([nx, ny]);
        seg -= step;
        left -= step;
        ax = nx;
        ay = ny;
        if (left <= 1e-9) {
          if (drawing && cur.length > 1) out.push(cur);
          drawing = !drawing;
          left = drawing ? on : off;
          cur = [[ax, ay]];
        }
      }
    }
    if (drawing && cur.length > 1) out.push(cur);
    return out;
  }

  /** Points every `step` mm along a polyline. */
  function resample(pts, step) {
    const out = [pts[0]];
    let carry = 0;
    for (let i = 1; i < pts.length; i += 1) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const seg = Math.hypot(bx - ax, by - ay);
      let d = step - carry;
      while (d <= seg) {
        const t = d / seg;
        out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
        d += step;
      }
      carry = seg - (d - step);
    }
    return out;
  }

  function dotsAlong(pts, step, r, role) {
    return resample(pts, step).map(([x, y]) => circleS(x, y, r, role, 8));
  }

  // affine [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f
  const I = [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const tr = (x, y) => [1, 0, 0, 1, x, y];
  const rot = (a) => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
  const scl = (sx, sy) => [sx, 0, 0, sy == null ? sx : sy, 0, 0];
  const about = (cx, cy, m) => mul(tr(cx, cy), mul(m, tr(-cx, -cy)));
  const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

  function xform(strokes, m) {
    return strokes.map((s) => ({ ...s, pts: s.pts.map((p) => apply(m, p)) }));
  }

  // ---------------------------------------------------------------- clipping

  /** Liang–Barsky clip of a stroke list to a rect; runs that leave and re-enter split. */
  function clipRect(strokes, r) {
    const out = [];
    const x0 = r.x;
    const y0 = r.y;
    const x1 = r.x + r.w;
    const y1 = r.y + r.h;
    const inside = ([x, y]) => x >= x0 - 1e-9 && x <= x1 + 1e-9 && y >= y0 - 1e-9 && y <= y1 + 1e-9;
    for (const s of strokes) {
      const pts = s.pts;
      if (!pts || pts.length < 2) continue;
      if (pts.every(inside)) {
        out.push(s);
        continue;
      }
      let run = null;
      for (let i = 1; i < pts.length; i += 1) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const dx = bx - ax;
        const dy = by - ay;
        let t0 = 0;
        let t1 = 1;
        let ok = true;
        for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
          if (Math.abs(p) < 1e-12) {
            if (q < 0) ok = false;
          } else {
            const t = q / p;
            if (p < 0) t0 = Math.max(t0, t);
            else t1 = Math.min(t1, t);
          }
        }
        if (!ok || t0 > t1) {
          run = null;
          continue;
        }
        const a = [ax + dx * t0, ay + dy * t0];
        const b = [ax + dx * t1, ay + dy * t1];
        if (run && t0 === 0) run.push(b);
        else {
          run = [a, b];
          out.push({ ...s, pts: run, closed: false });
        }
        if (t1 < 1) run = null;
      }
    }
    return out;
  }

  function pointInPolys(x, y, polys) {
    let inside = false;
    for (const poly of polys) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-300) + xi) inside = !inside;
      }
    }
    return inside;
  }

  function segHits(ax, ay, bx, by, polys) {
    const ts = [];
    const dx = bx - ax;
    const dy = by - ay;
    for (const poly of polys) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
        const [cx, cy] = poly[j];
        const [ex, ey] = poly[i];
        const fx = ex - cx;
        const fy = ey - cy;
        const den = dx * fy - dy * fx;
        if (Math.abs(den) < 1e-12) continue;
        const t = ((cx - ax) * fy - (cy - ay) * fx) / den;
        const u = ((cx - ax) * dy - (cy - ay) * dx) / den;
        if (t > 1e-9 && t < 1 - 1e-9 && u >= 0 && u <= 1) ts.push(t);
      }
    }
    return ts.sort((a, b) => a - b);
  }

  /** Keep the parts of strokes inside (or outside) closed polygons, even–odd. */
  function clipPolys(strokes, polys, keepInside = true) {
    if (!polys.length) return keepInside ? [] : strokes;
    const out = [];
    for (const s of strokes) {
      const pts = s.pts;
      let run = null;
      const flush = () => {
        if (run && run.length > 1) out.push({ ...s, pts: run, closed: false });
        run = null;
      };
      for (let i = 1; i < pts.length; i += 1) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const cuts = [0, ...segHits(ax, ay, bx, by, polys), 1];
        for (let c = 1; c < cuts.length; c += 1) {
          const ta = cuts[c - 1];
          const tb = cuts[c];
          const tm = (ta + tb) / 2;
          const keep = pointInPolys(ax + (bx - ax) * tm, ay + (by - ay) * tm, polys) === keepInside;
          const pa = [ax + (bx - ax) * ta, ay + (by - ay) * ta];
          const pb = [ax + (bx - ax) * tb, ay + (by - ay) * tb];
          if (!keep) {
            flush();
            continue;
          }
          if (!run) run = [pa];
          run.push(pb);
        }
      }
      flush();
    }
    if (keepInside) {
      // Unsplit closed strokes fully inside stay closed.
      for (const o of out) {
        const p = o.pts;
        if (p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-9) o.closed = true;
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- fills

  /** Parallel hatch inside closed polygons (even–odd), at angle (rad) and spacing (mm). */
  function hatch(polys, spacing, angle, role, phase = 0) {
    if (!polys.length || !(spacing > 0.02)) return [];
    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    const R = polys.map((poly) => poly.map(([x, y]) => [x * c - y * s, x * s + y * c]));
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const poly of R) for (const [, y] of poly) {
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const out = [];
    const ci = Math.cos(angle);
    const si = Math.sin(angle);
    const back = ([x, y]) => [x * ci - y * si, x * si + y * ci];
    let flip = false;
    for (let y = Math.ceil((y0 - phase) / spacing) * spacing + phase; y <= y1; y += spacing) {
      const xs = [];
      for (const poly of R) {
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
          const [xa, ya] = poly[j];
          const [xb, yb] = poly[i];
          if (ya > y !== yb > y) xs.push(xa + ((y - ya) * (xb - xa)) / (yb - ya));
        }
      }
      xs.sort((a, b) => a - b);
      const row = [];
      for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > 1e-6) row.push(S([back([xs[k], y]), back([xs[k + 1], y])], role));
      // Boustrophedon order keeps laser travel short.
      if (flip) row.reverse().forEach((r) => r.pts.reverse());
      flip = !flip;
      out.push(...row);
    }
    return out;
  }

  /**
   * Fill closed polygons in one of the fill styles shared by every module:
   * none, outline, hatch, cross, dots, cut (outline on the cut-through layer).
   */
  function fill(polys, style, spacing, angle, role) {
    role = role || "main";
    const outline = polys.map((p) => S(p, role, true));
    switch (style) {
      case "hatch":
        return hatch(polys, spacing, angle || 0, role);
      case "cross":
        return hatch(polys, spacing, angle || 0, role).concat(hatch(polys, spacing, (angle || 0) + Math.PI / 2, role));
      case "dots": {
        const out = [];
        let b = bounds(polys);
        const r = Math.max(0.08, spacing * 0.22);
        for (let y = b.y + spacing / 2, row = 0; y < b.y + b.h; y += spacing * 0.866, row += 1) {
          for (let x = b.x + (row % 2 ? spacing : spacing / 2); x < b.x + b.w; x += spacing) {
            if (pointInPolys(x, y, polys)) out.push(circleS(x, y, r, role, 8));
          }
        }
        return out;
      }
      case "cut":
        return polys.map((p) => S(p, "cut", true));
      case "outline":
        return outline;
      default:
        return [];
    }
  }

  function bounds(polys) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of polys) for (const [x, y] of p) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
    return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
  }

  // ---------------------------------------------------------------- fields → lines

  /** Isolines of f over rect at the given levels (marching squares, joined into polylines). */
  function contours(f, r, res, levels, role) {
    const nx = Math.max(2, Math.ceil(r.w / res));
    const ny = Math.max(2, Math.ceil(r.h / res));
    const dx = r.w / nx;
    const dy = r.h / ny;
    const v = new Float64Array((nx + 1) * (ny + 1));
    for (let j = 0; j <= ny; j += 1) for (let i = 0; i <= nx; i += 1) v[j * (nx + 1) + i] = f(r.x + i * dx, r.y + j * dy);
    const out = [];
    for (const L of levels) {
      const segs = [];
      for (let j = 0; j < ny; j += 1) {
        for (let i = 0; i < nx; i += 1) {
          const a = v[j * (nx + 1) + i] - L;
          const b = v[j * (nx + 1) + i + 1] - L;
          const c = v[(j + 1) * (nx + 1) + i + 1] - L;
          const d = v[(j + 1) * (nx + 1) + i] - L;
          const x = r.x + i * dx;
          const y = r.y + j * dy;
          const e = [];
          const edge = (p, q, p0, p1) => {
            if ((p > 0) !== (q > 0)) {
              const t = p / (p - q);
              e.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
            }
          };
          edge(a, b, [x, y], [x + dx, y]);
          edge(b, c, [x + dx, y], [x + dx, y + dy]);
          edge(c, d, [x + dx, y + dy], [x, y + dy]);
          edge(d, a, [x, y + dy], [x, y]);
          if (e.length === 2) segs.push([e[0], e[1]]);
          else if (e.length === 4) {
            const mid = (a + b + c + d) / 4;
            if ((mid > 0) === (a > 0)) {
              segs.push([e[0], e[3]], [e[1], e[2]]);
            } else {
              segs.push([e[0], e[1]], [e[2], e[3]]);
            }
          }
        }
      }
      for (const pts of joinSegs(segs)) out.push(S(pts, role, false));
    }
    return out;
  }

  function joinSegs(segs) {
    const key = ([x, y]) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`;
    const ends = new Map();
    const used = new Uint8Array(segs.length);
    segs.forEach((s, i) => {
      for (const k of [key(s[0]), key(s[1])]) {
        if (!ends.has(k)) ends.set(k, []);
        ends.get(k).push(i);
      }
    });
    const out = [];
    for (let i = 0; i < segs.length; i += 1) {
      if (used[i]) continue;
      used[i] = 1;
      const line = [segs[i][0], segs[i][1]];
      for (const dir of [1, 0]) {
        for (;;) {
          const tip = dir ? line[line.length - 1] : line[0];
          const cand = (ends.get(key(tip)) || []).find((j) => !used[j]);
          if (cand == null) break;
          used[cand] = 1;
          const s = segs[cand];
          const nxt = key(s[0]) === key(tip) ? s[1] : s[0];
          if (dir) line.push(nxt);
          else line.unshift(nxt);
        }
      }
      out.push(line);
    }
    return out;
  }

  /** Trace a streamline of a vector field (returns [vx, vy]) from (x, y), both ways. */
  function streamline(field, x, y, r, step, maxLen, both = true, stopNear) {
    const trace = (sgn) => {
      const pts = [[x, y]];
      let px = x;
      let py = y;
      let len = 0;
      while (len < maxLen) {
        // RK2 midpoint
        let [vx, vy] = field(px, py);
        let m = Math.hypot(vx, vy);
        if (m < 1e-9) break;
        const hx = px + (sgn * vx * step * 0.5) / m;
        const hy = py + (sgn * vy * step * 0.5) / m;
        [vx, vy] = field(hx, hy);
        m = Math.hypot(vx, vy);
        if (m < 1e-9) break;
        px += (sgn * vx * step) / m;
        py += (sgn * vy * step) / m;
        if (px < r.x || py < r.y || px > r.x + r.w || py > r.y + r.h) break;
        if (stopNear && stopNear(px, py)) {
          pts.push([px, py]);
          break;
        }
        pts.push([px, py]);
        len += step;
      }
      return pts;
    };
    const fwd = trace(1);
    if (!both) return fwd;
    const bwd = trace(-1);
    return bwd.reverse().concat(fwd.slice(1));
  }

  /** Ramer–Douglas–Peucker. */
  function simplify(pts, eps) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let best = -1;
      let bi = -1;
      const [ax, ay] = pts[a];
      const [bx, by] = pts[b];
      const dx = bx - ax;
      const dy = by - ay;
      const L = Math.hypot(dx, dy) || 1e-12;
      for (let i = a + 1; i < b; i += 1) {
        const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
        if (d > best) {
          best = d;
          bi = i;
        }
      }
      if (best > eps) {
        keep[bi] = 1;
        stack.push([a, bi], [bi, b]);
      }
    }
    return pts.filter((_, i) => keep[i]);
  }

  // ---------------------------------------------------------------- registry

  const modules = new Map();
  const GROUPS = ["Geometric", "Waves", "Physics", "Organic", "Diagram", "Text", "Combine"];

  /**
   * Register a module:
   * { id, name, group, about, params: [{ key, label, type: num|int|bool|select|text|textarea,
   *   min, max, step, def, options: [[value, label]…], hint }], draw(ctx, P, kids) → strokes,
   *   container: true for combinators (kids = child nodes), noClip: true to skip rect clipping }
   */
  function register(mod) {
    if (!mod.id || typeof mod.draw !== "function") throw new Error("Gen module needs id and draw().");
    mod.group = mod.group || "Other";
    mod.params = mod.params || [];
    modules.set(mod.id, mod);
    return mod;
  }

  /** Fill-style parameters any module can include with ...Gen.FILL_PARAMS. */
  const FILL_OPTIONS = [["hatch", "Hatch"], ["cross", "Cross-hatch"], ["dots", "Dots"], ["outline", "Outline"], ["cut", "Cut through"], ["none", "None"]];
  const fillParams = (def = "hatch", spacing = 0.25) => [
    { key: "fill", label: "Fill", type: "select", def, options: FILL_OPTIONS, hint: "How solid shapes are burned. Cut through drops the piece out unless it is small." },
    { key: "fillMm", label: "Fill spacing", type: "num", min: 0.08, max: 2, step: 0.01, def: spacing, unit: "mm" },
    { key: "fillAngle", label: "Fill angle", type: "num", min: -90, max: 90, step: 1, def: 45, unit: "°" },
  ];

  function defaultsFor(id) {
    const m = modules.get(id);
    const P = {};
    if (m) for (const p of m.params) P[p.key] = p.def;
    return P;
  }

  let nodeSeq = 0;
  function newId() {
    nodeSeq += 1;
    return `n${Date.now().toString(36)}${nodeSeq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  }

  /** A fresh node of module `id` with default params. */
  function node(id, params, children) {
    const m = modules.get(id);
    const n = { id: newId(), type: id, on: true, layer: "auto", params: { ...defaultsFor(id), ...(params || {}) }, sweep: {} };
    if (m && m.container) n.children = children || [];
    return n;
  }

  // ---------------------------------------------------------------- layers

  /** Colour layers. LightBurn picks the layer from the stroke colour; set one power per colour. */
  const LAYER_DEFAULTS = [
    { id: "L1", name: "Deep etch", color: "#000000", on: true },
    { id: "L2", name: "Medium", color: "#00E000", on: true },
    { id: "L3", name: "Light", color: "#D0D000", on: true },
    { id: "L4", name: "Faint", color: "#FF8000", on: true },
    { id: "L5", name: "Text", color: "#FF00FF", on: true },
    { id: "L6", name: "Extra", color: "#B4B4B4", on: true },
    { id: "score", name: "Score (blue)", color: "#0000FF", on: true, fixed: true },
    { id: "cut", name: "Cut through (red)", color: "#FF0000", on: true, fixed: true },
  ];
  const ROLES = [
    ["main", "Main lines"],
    ["accent", "Accents"],
    ["detail", "Detail"],
    ["grid", "Grid and ticks"],
    ["text", "Text"],
    ["cut", "Cut through"],
  ];
  const ROLE_DEFAULTS = { main: "L1", accent: "L2", detail: "L3", grid: "L4", text: "L5", cut: "cut" };

  function defaultLayers() {
    return { list: LAYER_DEFAULTS.map((l) => ({ ...l })), roles: { ...ROLE_DEFAULTS } };
  }

  // ---------------------------------------------------------------- sequencing + render

  const SEQ_MODES = [
    ["same", "Same seed"],
    ["new", "New seed each slide"],
    ["drift", "Drift (slow mutation)"],
    ["chain", "Chain (each slide seeds the next)"],
  ];
  const EASES = {
    linear: (t) => t,
    in: (t) => t * t,
    out: (t) => 1 - (1 - t) * (1 - t),
    inout: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    pingpong: (t) => 1 - Math.abs(1 - 2 * t),
  };

  function defaultSpec() {
    return {
      seed: Math.floor(Math.random() * 99999) + 1,
      seq: { mode: "new", drift: 0.15, motion: 1, ease: "linear" },
      root: node("stack", {}, []),
    };
  }

  /** Params of a node at sequence position t (sweeps), plus drift jitter. */
  function resolveParams(n, t, seq, seed) {
    const m = modules.get(n.type);
    const P = { ...defaultsFor(n.type), ...n.params };
    if (!m) return P;
    const ease = EASES[seq.ease] || EASES.linear;
    for (const p of m.params) {
      if (p.type !== "num" && p.type !== "int") continue;
      let v = Number(P[p.key]);
      if (!Number.isFinite(v)) v = Number(p.def) || 0;
      const to = n.sweep && n.sweep[p.key];
      if (to != null && to !== "" && Number.isFinite(Number(to))) v = lerp(v, Number(to), ease(t));
      if (seq.mode === "drift" && seq.drift > 0 && p.drift !== false) {
        const range = (p.max ?? v + 1) - (p.min ?? v - 1);
        const nz = makeNoiseCached(mix(seed, n.id, p.key)).n3(t * 2.3 + 0.37, 0.5, 0.5);
        v = clamp(v + nz * range * seq.drift, p.min ?? -Infinity, p.max ?? Infinity);
      }
      P[p.key] = p.type === "int" ? Math.round(v) : v;
    }
    return P;
  }

  const noiseCache = new Map();
  function makeNoiseCached(seed) {
    let n = noiseCache.get(seed);
    if (!n) {
      n = makeNoise(seed);
      noiseCache.set(seed, n);
      if (noiseCache.size > 400) noiseCache.delete(noiseCache.keys().next().value);
    }
    return n;
  }

  /** Draw one node (and its children) into ctx.rect. */
  function drawNode(n, ctx) {
    if (!n || n.on === false) return [];
    const m = modules.get(n.type);
    if (!m) return [];
    const seed = mix(ctx.seed, n.id);
    const P = resolveParams(n, ctx.t, ctx.seq, ctx.seed);
    const sub = {
      ...ctx,
      rng: new Rng(seed),
      noise: makeNoiseCached(seed),
      nodeSeed: seed,
      depth: (ctx.depth || 0) + 1,
    };
    let out;
    try {
      out = m.draw(sub, P, n.children || []) || [];
    } catch (err) {
      console.warn(`[gen] ${n.type} failed`, err);
      out = [];
    }
    if (n.layer && n.layer !== "auto") out = out.map((s) => ({ ...s, layer: n.layer }));
    if (!m.noClip) out = clipRect(out, ctx.rect);
    return out;
  }

  /** A knockout marker: modules drawn before it lose their lines inside this polygon. */
  const KNOCK = "_knock";
  function knock(poly) {
    return { pts: poly, role: KNOCK, closed: true };
  }

  /** Child drawing for combinators: same slide, own rect / seed salt. Knockouts apply here. */
  function drawKids(kids, ctx, rect, salt) {
    const c = { ...ctx, rect: rect || ctx.rect, seed: salt == null ? ctx.seed : mix(ctx.seed, salt) };
    let out = [];
    for (const k of kids) {
      const part = drawNode(k, c);
      const holes = part.filter((s) => s.role === KNOCK).map((s) => s.pts);
      if (holes.length) out = clipPolys(out, holes, false);
      for (const s of part) if (s.role !== KNOCK) out.push(s);
    }
    return out;
  }

  function slideSeed(spec, k, n, w, h, carousel) {
    const base = Math.floor(Number(spec.seed) || 1);
    const mode = spec.seq && spec.seq.mode;
    if (mode === "new") return mix(base, "slide", k);
    if (mode === "chain") {
      // Each slide's seed comes from the drawing before it, so a change early on runs down the set.
      const key = JSON.stringify([spec, n, Math.round(w * 1000), Math.round(h * 1000)]);
      let seeds = chainMemo.get(key);
      if (!seeds) {
        seeds = [base];
        chainMemo.set(key, seeds);
        if (chainMemo.size > 40) chainMemo.delete(chainMemo.keys().next().value);
      }
      while (seeds.length <= k) {
        const j = seeds.length - 1;
        const prev = renderRaw(spec, j, n, w, h, seeds[j], carousel);
        let len = 0;
        for (const st of prev) len += polyLen(st.pts);
        seeds.push(mix(seeds[j], Math.round(len * 100), prev.length));
      }
      return seeds[k];
    }
    return base;
  }
  const chainMemo = new Map();

  function renderRaw(spec, k, n, w, h, seed, carousel) {
    const seq = { mode: "same", drift: 0, motion: 1, ease: "linear", ...(spec.seq || {}) };
    const t = n > 1 ? k / (n - 1) : 0;
    const ctx = {
      rect: { x: 0, y: 0, w, h },
      W: w,
      H: h,
      t,
      time: t * (Number(seq.motion) || 0),
      k,
      n,
      seed,
      baseSeed: Math.floor(Number(spec.seed) || 1),
      seq,
      carousel: carousel == null ? k + 1 : carousel,
      drawNode,
      drawKids,
    };
    return drawNode(spec.root, ctx);
  }

  const renderCache = new Map();

  /**
   * Strokes of slide k of n for a spec, in a w×h mm window at (0, 0), each with its layer
   * resolved and colour attached: [{ pts, closed, role, layer, color }].
   */
  function render(spec, k, n, w, h, layers, carousel) {
    layers = layers || defaultLayers();
    const key = JSON.stringify([spec, k, n, Math.round(w * 1000), Math.round(h * 1000), carousel, layers]);
    if (renderCache.has(key)) return renderCache.get(key);
    const seed = slideSeed(spec, k, n, w, h, carousel);
    const raw = renderRaw(spec, k, n, w, h, seed, carousel);
    const byId = new Map(layers.list.map((l) => [l.id, l]));
    const out = [];
    for (const s of raw) {
      if (s.role === KNOCK) continue;
      const lid = s.layer || layers.roles[s.role] || layers.roles.main || "L1";
      const L = byId.get(lid) || byId.get("L1");
      if (!L || L.on === false) continue;
      if (!s.pts || s.pts.length < 2) continue;
      out.push({ pts: s.pts, closed: !!s.closed, role: s.role, layer: L.id, color: L.color });
    }
    out.seed = seed;
    renderCache.set(key, out);
    if (renderCache.size > 600) renderCache.delete(renderCache.keys().next().value);
    return out;
  }

  // ---------------------------------------------------------------- checks

  /**
   * Per-layer stroke count, length and burned area, on a 0.1 mm grid (about one kerf):
   * coverage is the share of the window the laser touches; crowded is the share of burned
   * cells that more than one stroke passes through (lines that will merge in the acrylic).
   */
  function stats(strokes, w, h, kerf = 0.1) {
    const res = kerf;
    const nx = Math.max(1, Math.ceil(w / res));
    const ny = Math.max(1, Math.ceil(h / res));
    const owner = new Int32Array(nx * ny).fill(-1);
    const multi = new Uint8Array(nx * ny);
    const per = new Map();
    let hit = 0;
    let crowded = 0;
    strokes.forEach((s, si) => {
      let L = per.get(s.layer);
      if (!L) {
        L = { layer: s.layer, color: s.color, count: 0, len: 0, cells: 0 };
        per.set(s.layer, L);
      }
      L.count += 1;
      L.len += polyLen(s.pts);
      for (let i = 1; i < s.pts.length; i += 1) {
        const [ax, ay] = s.pts[i - 1];
        const [bx, by] = s.pts[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (res * 0.5)));
        for (let j = 0; j <= steps; j += 1) {
          const x = Math.floor((ax + ((bx - ax) * j) / steps) / res);
          const y = Math.floor((ay + ((by - ay) * j) / steps) / res);
          if (x < 0 || y < 0 || x >= nx || y >= ny) continue;
          const c = y * nx + x;
          if (owner[c] === -1) {
            owner[c] = si;
            hit += 1;
            L.cells += 1;
          } else if (owner[c] !== si && !multi[c]) {
            multi[c] = 1;
            crowded += 1;
          }
        }
      }
    });
    return {
      layers: [...per.values()],
      count: strokes.length,
      len: [...per.values()].reduce((a, l) => a + l.len, 0),
      coverage: hit / (nx * ny),
      crowded: hit ? crowded / hit : 0,
    };
  }

  /** A standalone SVG of one slide (thumbnails, previews). */
  function toSvg(strokes, w, h, opts = {}) {
    const f = (v) => (Math.round(v * 1000) / 1000).toString();
    const sw = opts.stroke || 0.12;
    const groups = new Map();
    for (const s of strokes) {
      const d = "M" + s.pts.map((p) => `${f(p[0])},${f(p[1])}`).join("L") + (s.closed ? "Z" : "");
      if (!groups.has(s.color)) groups.set(s.color, []);
      groups.get(s.color).push(d);
    }
    let body = "";
    for (const [c, ds] of groups) body += `<path d="${ds.join("")}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const bg = opts.bg ? `<rect width="${w}" height="${h}" fill="${opts.bg}"/>` : "";
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${opts.px || w * 8}" height="${((opts.px || w * 8) * h) / w}">${bg}${body}</svg>`;
  }

  global.Gen = {
    // random
    Rng,
    mix,
    hashStr,
    makeNoise: makeNoiseCached,
    // geometry
    TAU,
    clamp,
    lerp,
    S,
    lineS,
    circlePts,
    circleS,
    ellipsePts,
    arcPts,
    rectPts,
    ngonPts,
    arrowS,
    polyLen,
    dashPts,
    resample,
    dotsAlong,
    mat: { I, mul, tr, rot, scl, about, apply },
    xform,
    clipRect,
    clipPolys,
    pointInPolys,
    hatch,
    fill,
    fillParams,
    FILL_OPTIONS,
    bounds,
    contours,
    joinSegs,
    streamline,
    simplify,
    // registry
    register,
    modules,
    GROUPS,
    defaultsFor,
    node,
    newId,
    // layers
    LAYER_DEFAULTS,
    ROLES,
    ROLE_DEFAULTS,
    defaultLayers,
    // sequence + render
    SEQ_MODES,
    EASES,
    defaultSpec,
    resolveParams,
    drawNode,
    drawKids,
    knock,
    render,
    stats,
    toSvg,
  };
})(window);
