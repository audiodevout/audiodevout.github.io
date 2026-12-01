/** Generate text: single-stroke engraving fonts (gen/fonts.js), a layout helper, and the Text module. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const FONTS = global.GenFonts || {};

  /** Mono: the Sans strokes centred in one fixed advance, wide letters squeezed to fit. */
  if (FONTS.sans && !FONTS.mono) {
    const src = FONTS.sans;
    const cell = src.cap * 0.78;
    const room = src.cap * 0.68;
    const g = {};
    for (const [ch, [, d]] of Object.entries(src.g)) {
      if (!d) {
        g[ch] = [cell, d];
        continue;
      }
      const strokes = d.split("|").map((st) => st.split(" ").map((pt) => pt.split(",").map(Number)));
      let x0 = Infinity;
      let x1 = -Infinity;
      for (const st of strokes) for (const [x] of st) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x));
      const sx = x1 - x0 > room ? room / (x1 - x0) : 1;
      const off = (cell - (x1 - x0) * sx) / 2;
      g[ch] = [cell, strokes.map((st) => st.map(([x, y]) => `${Math.round(off + (x - x0) * sx)},${y}`).join(" ")).join("|")];
    }
    FONTS.mono = { name: "Mono", cap: src.cap, g };
  }
  const FONT_OPTIONS = ["mono", ...Object.keys(FONTS).filter((k) => k !== "mono")].filter((k) => FONTS[k]).map((k) => [k, FONTS[k].name]);

  /** A few Greek letters for plot labels (the Hershey set here is Latin only), drawn for a 662-unit cap. */
  function ell(cx, cy, rx, ry, a0 = 0, a1 = Math.PI * 2, n = 24) {
    const pts = [];
    for (let i = 0; i <= n; i += 1) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push([Math.round(cx + rx * Math.cos(a)), Math.round(cy + ry * Math.sin(a))]);
    }
    return pts;
  }
  const GREEK = {
    "Δ": [600, [[[60, 0], [300, 662], [540, 0], [60, 0]]]],
    "λ": [560, [[[80, 0], [300, 662]], [[190, 330], [480, 0]]]],
    "π": [580, [[[60, 440], [520, 440]], [[180, 440], [150, 0]], [[400, 440], [420, 0]]]],
    "θ": [580, [ell(290, 331, 210, 331), [[80, 331], [500, 331]]]],
    "μ": [560, [[[90, -200], [90, 440]], [[90, 100], [150, 20], [260, 0], [360, 40], [430, 140], [430, 440]], [[430, 140], [440, 30], [500, 0]]]],
    "α": [540, [ell(230, 220, 160, 220, 0.3, Math.PI * 2 - 0.3), [[380, 440], [400, 60], [470, 0]]]],
    "Σ": [560, [[[480, 662], [80, 662], [330, 331], [80, 0], [480, 0]]]],
    "ω": [600, [[[80, 440], [60, 200], [110, 40], [200, 0], [280, 80], [290, 260]], [[290, 260], [300, 80], [380, 0], [470, 40], [520, 200], [500, 440]]]],
    "φ": [600, [ell(300, 220, 200, 220), [[300, 662], [300, -200]]]],
    "Ω": [620, [[[80, 0], [220, 0], [220, 80], ...ell(310, 380, 230, 282, Math.PI * 0.72, Math.PI * 2.28, 30), [400, 80], [400, 0], [540, 0]]]],
  };

  const parsed = new Map();
  function glyph(font, ch) {
    const f = FONTS[font] || FONTS.mono || FONTS.sans;
    if (!f) return null;
    const key = `${font}:${ch}`;
    if (parsed.has(key)) return parsed.get(key);
    let out = null;
    const own = f.g[ch] || f.g[ch.normalize("NFD")[0]];
    if (!own && GREEK[ch]) {
      const k = f.cap / 662;
      const [adv, strokes] = GREEK[ch];
      const mono = font === "mono";
      const sx = mono ? Math.min(1, (f.cap * 0.68) / (adv * k)) : 1;
      const off = mono ? (f.cap * 0.78 - adv * k * sx) / 2 : 0;
      out = { adv: mono ? f.cap * 0.78 : adv * k, strokes: strokes.map((st) => st.map(([x, y]) => [off + x * k * sx, y * k])) };
    } else {
      const g = own || f.g["?"];
      if (g) {
        const strokes = g[1] ? g[1].split("|").map((s) => s.split(" ").map((p) => p.split(",").map(Number))) : [];
        out = { adv: g[0], strokes };
      }
    }
    parsed.set(key, out);
    return out;
  }

  function lineWidth(str, font, size, track) {
    const f = FONTS[font] || FONTS.mono || FONTS.sans;
    if (!f) return 0;
    const k = size / f.cap;
    let w = 0;
    for (const ch of str) {
      const g = glyph(font, ch);
      w += (g ? g.adv : font === "mono" ? f.cap * 0.78 : f.cap * 0.6) * k + track;
    }
    return Math.max(0, w - track);
  }

  function wrap(text, font, size, track, maxW) {
    const lines = [];
    for (const para of String(text).split("\n")) {
      if (!(maxW > 0)) {
        lines.push(para);
        continue;
      }
      let cur = "";
      for (const word of para.split(/\s+/)) {
        const next = cur ? `${cur} ${word}` : word;
        if (cur && lineWidth(next, font, size, track) > maxW) {
          lines.push(cur);
          cur = word;
        } else cur = next;
      }
      lines.push(cur);
    }
    return lines;
  }

  /**
   * Strokes for text. size = cap height in mm; x, y is the anchor; align left|center|right;
   * valign top|middle|bottom (of the whole block); angle in degrees about the anchor.
   */
  function textStrokes(text, o = {}) {
    const font = FONTS[o.font] ? o.font : FONTS.mono ? "mono" : "sans";
    const f = FONTS[font];
    if (!f || text == null || text === "") return [];
    const size = o.size || 2;
    const k = size / f.cap;
    const track = o.track || 0;
    const lh = size * (o.lineHeight || 1.6);
    const lines = wrap(text, font, size, track, o.maxW);
    const blockH = size + lh * (lines.length - 1);
    const va = o.valign || "top";
    let top = va === "middle" ? -blockH / 2 : va === "bottom" ? -blockH : 0;
    const out = [];
    const role = o.role || "text";
    const rot = ((o.angle || 0) * Math.PI) / 180;
    const ca = Math.cos(rot);
    const sa = Math.sin(rot);
    const ax = o.x || 0;
    const ay = o.y || 0;
    for (const line of lines) {
      const w = lineWidth(line, font, size, track);
      let x = o.align === "center" ? -w / 2 : o.align === "right" ? -w : 0;
      const base = top + size;
      for (const ch of line) {
        const g = glyph(font, ch);
        if (g) {
          for (const st of g.strokes) {
            if (st.length < 2) continue;
            out.push(
              G.S(
                st.map(([gx, gy]) => {
                  const lx = x + gx * k;
                  const ly = base - gy * k;
                  return [ax + lx * ca - ly * sa, ay + lx * sa + ly * ca];
                }),
                role
              )
            );
          }
          x += g.adv * k + track;
        } else x += (font === "mono" ? f.cap * 0.78 : f.cap * 0.6) * k + track;
      }
      top += lh;
    }
    return out;
  }

  /** {n} slide in set, {N} set length, {c} carousel slot, {seed}, {t} 0–1, {%} percent through. */
  function tokens(str, ctx) {
    return String(str)
      .replace(/\{n\}/g, String(ctx.k + 1))
      .replace(/\{N\}/g, String(ctx.n))
      .replace(/\{c\}/g, String(ctx.carousel).padStart(2, "0"))
      .replace(/\{seed\}/g, String(ctx.seed % 100000))
      .replace(/\{t\}/g, ctx.t.toFixed(2))
      .replace(/\{%\}/g, `${Math.round(ctx.t * 100)}%`);
  }

  G.FONT_OPTIONS = FONT_OPTIONS;
  G.textStrokes = textStrokes;
  G.textWidth = lineWidth;
  G.textTokens = tokens;

  const ANCHORS = [
    ["tl", "Top left"],
    ["t", "Top"],
    ["tr", "Top right"],
    ["l", "Left"],
    ["c", "Centre"],
    ["r", "Right"],
    ["bl", "Bottom left"],
    ["b", "Bottom"],
    ["br", "Bottom right"],
  ];

  G.register({
    id: "text",
    name: "Text",
    group: "Text",
    collage: false,
    about: "Single-line engraving text. {n} slide number, {N} slides in the set, {c} carousel slot, {seed}, {%} how far through.",
    params: [
      { key: "text", label: "Text", type: "textarea", def: "FIG. {n}\nplate {c}" },
      {
        key: "mode",
        label: "Across slides",
        type: "select",
        def: "all",
        options: [["all", "Same text on every slide"], ["line", "One line per slide"], ["word", "One word per slide"], ["reveal", "Typewriter reveal"], ["random", "Random line"]],
      },
      { key: "font", label: "Font", type: "select", def: "mono", options: FONT_OPTIONS },
      { key: "size", label: "Letter height", type: "num", min: 0.5, max: 20, step: 0.1, def: 1.6, unit: "mm" },
      { key: "anchor", label: "Place", type: "select", def: "bl", options: ANCHORS },
      { key: "dx", label: "Move X", type: "num", min: -40, max: 40, step: 0.1, def: 1, unit: "mm" },
      { key: "dy", label: "Move Y", type: "num", min: -40, max: 40, step: 0.1, def: 1, unit: "mm" },
      { key: "angle", label: "Angle", type: "num", min: -180, max: 180, step: 1, def: 0, unit: "°" },
      { key: "wrapMm", label: "Wrap width", type: "num", min: 0, max: 40, step: 0.5, def: 0, unit: "mm", hint: "0 = no wrapping" },
      { key: "track", label: "Letter spacing", type: "num", min: -0.5, max: 3, step: 0.05, def: 0.1, unit: "mm" },
      { key: "box", label: "Box around it", type: "bool", def: false },
      { key: "knock", label: "Clear lines behind it", type: "bool", def: false, hint: "Cuts away the modules above this one in the list where the text sits" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const raw = String(P.text || "");
      const lines = raw.split("\n").filter((l) => l.trim() !== "");
      let txt;
      if (P.mode === "line") txt = lines.length ? lines[ctx.k % lines.length] : "";
      else if (P.mode === "word") {
        const words = raw.split(/\s+/).filter(Boolean);
        txt = words.length ? words[ctx.k % words.length] : "";
      } else if (P.mode === "reveal") {
        const chars = [...raw];
        txt = chars.slice(0, Math.ceil(chars.length * (ctx.n > 1 ? (ctx.k + 1) / ctx.n : 1))).join("");
      } else if (P.mode === "random") txt = lines.length ? ctx.rng.fork(`line${ctx.k}`).pick(lines) : "";
      else txt = raw;
      txt = tokens(txt, ctx);
      const a = P.anchor || "c";
      const h = a.includes("l") ? "left" : a.includes("r") ? "right" : "center";
      const v = a.startsWith("t") ? "top" : a.startsWith("b") ? "bottom" : "middle";
      const x = h === "left" ? r.x + P.dx : h === "right" ? r.x + r.w - P.dx : r.x + r.w / 2 + P.dx;
      const y = v === "top" ? r.y + P.dy : v === "bottom" ? r.y + r.h - P.dy : r.y + r.h / 2 + P.dy;
      const out = textStrokes(txt, { x, y, size: P.size, font: P.font, align: h, valign: v, angle: P.angle, maxW: P.wrapMm, track: P.track });
      if ((P.box || P.knock) && out.length) {
        const b = G.bounds(out.map((s) => s.pts));
        const pad = P.size * 0.5;
        const box = G.rectPts(b.x - pad, b.y - pad, b.w + 2 * pad, b.h + 2 * pad);
        if (P.box) out.push(G.S(box, "grid", true));
        if (P.knock) out.push(G.knock(box));
      }
      return out;
    },
  });
})(window);
