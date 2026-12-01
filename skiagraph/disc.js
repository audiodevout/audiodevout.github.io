/**
 * Disc mode (disc.html): one round piece instead of slides. The Generate panel draws into the
 * square that holds the art band; every stroke is then clipped to the ring between the shaft
 * padding and the rim padding. Export: one SVG in mm with the art, the shaft hole and the
 * outer cut (both red, hole first so the disc stays put while it is cut).
 */
(function () {
  "use strict";
  const G = window.Gen;
  const $ = (id) => document.getElementById(id);
  const MARGIN = 1; // mm of empty sheet round the disc in the SVG
  const CUT = "#FF0000";
  const HAIR = 0.1;

  const store = {
    get(k, d) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? d : JSON.parse(v);
      } catch (e) {
        return d;
      }
    },
    set(k, v) {
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (e) {}
    },
  };

  // ---------------------------------------------------------------- state

  const DEFAULTS = { disc: 100, shaft: 6, padOut: 4, padIn: 4 };
  const dims = { ...DEFAULTS, ...store.get("skiagraph.disc", {}) };
  const slot = { id: "disc", name: "disc", gen: store.get("skiagraph.discGen", null) || G.preset("cymaticsRound") };
  let layers = store.get("aadisc.genLayers", null) || G.defaultLayers();

  /** The art band: outer and inner radius (mm, from the centre) and the square it is drawn in. */
  function band() {
    const R = Math.max(1, dims.disc / 2 - dims.padOut);
    const r = Math.max(0, dims.shaft / 2 + dims.padIn);
    return { R, r, size: 2 * R };
  }

  // ---------------------------------------------------------------- ring clip

  /** Parameters t in (0, 1) where segment a→b crosses the circle of radius rad about (c, c). */
  function crossings(ax, ay, bx, by, c, rad, out) {
    const dx = bx - ax;
    const dy = by - ay;
    const fx = ax - c;
    const fy = ay - c;
    const A = dx * dx + dy * dy;
    if (A < 1e-18 || rad <= 0) return;
    const B = 2 * (fx * dx + fy * dy);
    const C = fx * fx + fy * fy - rad * rad;
    const disc = B * B - 4 * A * C;
    if (disc <= 0) return;
    const s = Math.sqrt(disc);
    for (const t of [(-B - s) / (2 * A), (-B + s) / (2 * A)]) if (t > 1e-9 && t < 1 - 1e-9) out.push(t);
  }

  /** Keep the parts of strokes inside the ring r ≤ |p − centre| ≤ R; centre at (R, R). */
  function clipRing(strokes, R, r) {
    const out = [];
    const c = R;
    const inRing = (x, y) => {
      const d = Math.hypot(x - c, y - c);
      return d <= R + 1e-7 && d >= r - 1e-7;
    };
    for (const s of strokes) {
      let pts = s.pts;
      if (!pts || pts.length < 2) continue;
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (s.closed && (first[0] !== last[0] || first[1] !== last[1])) pts = [...pts, first];
      const runs = [];
      let run = null;
      let cut = false;
      for (let i = 1; i < pts.length; i += 1) {
        const [ax, ay] = pts[i - 1];
        const [bx, by] = pts[i];
        const ts = [];
        crossings(ax, ay, bx, by, c, R, ts);
        crossings(ax, ay, bx, by, c, r, ts);
        ts.sort((p, q) => p - q);
        if (ts.length) cut = true;
        const cuts = [0, ...ts, 1];
        for (let k = 1; k < cuts.length; k += 1) {
          const ta = cuts[k - 1];
          const tb = cuts[k];
          const tm = (ta + tb) / 2;
          const pa = [ax + (bx - ax) * ta, ay + (by - ay) * ta];
          const pb = [ax + (bx - ax) * tb, ay + (by - ay) * tb];
          // Ends checked too, so a line that only grazes the rim is dropped.
          if (!inRing(ax + (bx - ax) * tm, ay + (by - ay) * tm) || !inRing(pa[0], pa[1]) || !inRing(pb[0], pb[1])) {
            cut = true;
            run = null;
            continue;
          }
          if (!run) {
            run = [pa];
            runs.push(run);
          }
          run.push(pb);
        }
      }
      // A closed stroke cut once at its start point joins back into one line.
      if (s.closed && runs.length > 1) {
        const a = runs[0];
        const z = runs[runs.length - 1];
        const za = z[z.length - 1];
        if (Math.hypot(za[0] - a[0][0], za[1] - a[0][1]) < 1e-9) {
          runs[0] = [...z, ...a.slice(1)];
          runs.pop();
        }
      }
      const whole = !cut;
      for (const p of runs) if (p.length > 1) out.push({ ...s, pts: whole ? s.pts : p, closed: whole ? s.closed : false });
    }
    return out;
  }

  // Everything in this page that renders (panel strip, checks, preview, export) sees the ring.
  const rawRender = G.render;
  G.render = function (spec, k, n, w, h, L, carousel) {
    const b = band();
    const strokes = rawRender(spec, k, n, w, h, L, carousel);
    const out = clipRing(strokes, b.R, b.r);
    out.seed = strokes.seed;
    return out;
  };
  // Burn share is of the ring, not of the square around it.
  const rawStats = G.stats;
  G.stats = function (strokes, w, h, kerf) {
    const st = rawStats(strokes, w, h, kerf);
    const b = band();
    const ring = Math.PI * (b.R * b.R - b.r * b.r);
    if (ring > 0) st.coverage = Math.min(1, (st.coverage * w * h) / ring);
    return st;
  };

  const strokes = () => {
    const b = band();
    return G.render(slot.gen, 0, 1, b.size, b.size, layers, 1);
  };

  // ---------------------------------------------------------------- inputs

  const inputs = { disc: $("discD"), shaft: $("shaftD"), padOut: $("padOut"), padIn: $("padIn") };
  for (const [k, el] of Object.entries(inputs)) {
    el.value = dims[k];
    el.addEventListener("input", () => {
      const v = Number(el.value);
      if (!Number.isFinite(v) || v < 0) return;
      dims[k] = v;
      store.set("skiagraph.disc", dims);
      update();
    });
  }
  $("discReset").addEventListener("click", () => {
    Object.assign(dims, DEFAULTS);
    for (const [k, el] of Object.entries(inputs)) el.value = dims[k];
    store.set("skiagraph.disc", dims);
    update();
  });

  function problem() {
    const b = band();
    if (!(dims.disc > 0)) return "Set a disc diameter.";
    if (dims.shaft >= dims.disc) return "The shaft hole is as wide as the disc.";
    if (b.R - b.r < 1) return "No room for art: the paddings meet. Shrink a padding or the shaft, or widen the disc.";
    return "";
  }

  // ---------------------------------------------------------------- preview + export

  const f = (v) => (Math.round(v * 1000) / 1000).toString();

  function artPaths(list, ox, oy) {
    const groups = new Map();
    for (const s of list) {
      const d = "M" + s.pts.map((p) => `${f(p[0] + ox)},${f(p[1] + oy)}`).join("L") + (s.closed ? "Z" : "");
      if (!groups.has(s.color)) groups.set(s.color, []);
      groups.get(s.color).push(d);
    }
    return groups;
  }

  /** The laser file: art layers, then the shaft hole, then the outer cut. */
  function discSvg() {
    const D = dims.disc;
    const W = D + 2 * MARGIN;
    const c = W / 2;
    const off = MARGIN + dims.padOut;
    let body = "";
    for (const [color, ds] of artPaths(strokes(), off, off)) {
      body += `<path d="${ds.join("")}" fill="none" stroke="${color}" stroke-width="${HAIR}" stroke-linecap="round" stroke-linejoin="round"/>\n`;
    }
    if (dims.shaft > 0) body += `<circle id="shaft" cx="${f(c)}" cy="${f(c)}" r="${f(dims.shaft / 2)}" fill="none" stroke="${CUT}" stroke-width="${HAIR}"/>\n`;
    body += `<circle id="outer" cx="${f(c)}" cy="${f(c)}" r="${f(D / 2)}" fill="none" stroke="${CUT}" stroke-width="${HAIR}"/>\n`;
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n` +
      `<svg xmlns="http://www.w3.org/2000/svg" width="${f(W)}mm" height="${f(W)}mm" viewBox="0 0 ${f(W)} ${f(W)}" version="1.1">\n` +
      `<!-- mm. disc ${f(D)} · shaft ${f(dims.shaft)} · padding out ${f(dims.padOut)} in ${f(dims.padIn)} · seed ${slot.gen.seed}. ${CUT} cut (shaft first, then outer) · other colours are Generate layers (one power each) -->\n` +
      body +
      `</svg>\n`
    );
  }

  function drawPreview() {
    const msg = problem();
    const D = Math.max(1, dims.disc);
    const W = D + 2 * MARGIN;
    const c = W / 2;
    const b = band();
    const off = MARGIN + dims.padOut;
    const px = Math.max(0.15, D / 500); // keeps lines visible at any disc size
    let art = "";
    if (!msg) for (const [color, ds] of artPaths(strokes(), off, off)) art += `<path d="${ds.join("")}" stroke="${color}"/>`;
    const guide = `stroke="var(--score)" stroke-width="${px}" stroke-dasharray="${px * 6} ${px * 4}" fill="none" opacity="0.6"`;
    $("discPreview").innerHTML =
      `<svg viewBox="0 0 ${f(W)} ${f(W)}" role="img" aria-label="Disc preview">` +
      `<circle cx="${f(c)}" cy="${f(c)}" r="${f(D / 2)}" fill="#efece6"/>` +
      `<g fill="none" stroke-width="${px}" stroke-linecap="round" stroke-linejoin="round">${art}</g>` +
      `<circle cx="${f(c)}" cy="${f(c)}" r="${f(b.R)}" ${guide}/>` +
      (b.r > 0 ? `<circle cx="${f(c)}" cy="${f(c)}" r="${f(b.r)}" ${guide}/>` : "") +
      (dims.shaft > 0 ? `<circle cx="${f(c)}" cy="${f(c)}" r="${f(dims.shaft / 2)}" fill="var(--bg)" stroke="${CUT}" stroke-width="${px * 1.5}"/>` : "") +
      `<circle cx="${f(c)}" cy="${f(c)}" r="${f(D / 2)}" fill="none" stroke="${CUT}" stroke-width="${px * 1.5}"/>` +
      `</svg>`;
    $("discStatus").textContent =
      msg || `Art band ${f(b.r * 2)}–${f(b.R * 2)} mm across (${f(b.R - b.r)} mm wide). Dashed: padding. Red: cuts.`;
    $("dlSvg").disabled = !!msg;
  }

  let timer = 0;
  function update() {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      drawPreview();
      GenUI.strip();
    }, 60);
  }

  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    window.setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 4000);
  }

  $("dlSvg").addEventListener("click", () => {
    if (problem()) return;
    download(`disc_${f(dims.disc)}mm_shaft${f(dims.shaft)}_seed${slot.gen.seed}.svg`, discSvg());
  });

  // ---------------------------------------------------------------- theme

  const themeBtn = $("themeBtn");
  const syncTheme = () => (themeBtn.textContent = document.documentElement.dataset.theme === "dark" ? "Light" : "Dark");
  themeBtn.addEventListener("click", () => {
    const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem("skiagraph.theme", t);
    } catch (e) {}
    syncTheme();
  });
  syncTheme();

  // ---------------------------------------------------------------- Generate panel

  GenUI.mount($("sec-gen"), {
    genSlot: () => slot,
    genSlots: () => [slot],
    changed: () => {
      store.set("skiagraph.discGen", slot.gen);
      drawPreview();
    },
    slides: () => {
      const b = band();
      return { n: 1, w: b.size, h: b.size, sets: false, carousel: () => 1 };
    },
    layers: () => layers,
    setLayers: (L) => {
      layers = L;
      store.set("aadisc.genLayers", L);
      drawPreview();
    },
    download,
  });
  GenUI.refresh();
  drawPreview();

  window.__discTest = { svg: discSvg, dims, slot, clipRing };
})();
