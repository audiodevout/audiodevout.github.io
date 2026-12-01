/** Generate texture modules from the TouchDesigner exports: torrential noise and the morse / glyph field. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const { S } = G;

  // ---------------------------------------------------------------- torrential noise

  G.register({
    id: "torrent",
    name: "Torrential noise",
    group: "Organic",
    about: "Domain-warped noise drawn as dense contour bands: eddies, pinched saddles and pooled blobs. Motion stirs the field between slides.",
    params: [
      { key: "scale", label: "Eddy size", type: "num", min: 2, max: 40, step: 0.5, def: 12, unit: "mm" },
      { key: "warp", label: "Warp", type: "num", min: 0, max: 6, step: 0.05, def: 3, hint: "How far the noise folds into itself" },
      { key: "octaves", label: "Octaves", type: "int", min: 1, max: 6, def: 1, hint: "More octaves roughen the eddies" },
      { key: "lines", label: "Contour lines", type: "int", min: 2, max: 80, def: 40 },
      { key: "bunch", label: "Bunching", type: "num", min: 0.2, max: 4, step: 0.05, def: 1.2, hint: "Above 1 packs the lines into the rims, like the bright edges of the eddies" },
      { key: "cut", label: "Leave dark", type: "num", min: 0, max: 1, step: 0.01, def: 0.25, hint: "Share of the lowest values left empty, so the blobs read as solid" },
      { key: "pool", label: "Pool outlines", type: "bool", def: true, hint: "Outline the empty pools on their own layer" },
      { key: "res", label: "Detail", type: "num", min: 0.06, max: 0.5, step: 0.01, def: 0.18, unit: "mm" },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const nz = ctx.noise;
      const s = 1 / Math.max(0.5, P.scale);
      const oct = Math.max(1, P.octaves | 0);
      const w = P.warp;
      const z = ctx.time * 0.8;
      // Two levels of warp (Quilez): the field is read through itself, which makes the eddies.
      const f = (x, y) => {
        const px = x * s;
        const py = y * s;
        const qx = nz.fbm(px + 1.7, py + 9.2, z, oct);
        const qy = nz.fbm(px + 8.3, py + 2.8, z, oct);
        const rx = nz.fbm(px + w * qx + 4.1, py + w * qy + 7.3, z + 0.3, oct);
        const ry = nz.fbm(px + w * qx + 2.2, py + w * qy + 5.9, z + 0.3, oct);
        return nz.fbm(px + w * rx, py + w * ry, z + 0.6, oct);
      };
      // The warped fbm sits roughly in −0.5…0.5; levels spread over it with a power curve.
      const n = Math.max(2, P.lines | 0);
      const lo = -0.5 + Math.max(0, Math.min(0.98, P.cut));
      const hi = 0.55;
      const levels = [];
      for (let i = 0; i < n; i += 1) {
        const u = (i + 0.5) / n;
        const b = Math.max(0.2, P.bunch);
        const t = u < 0.5 ? 0.5 * Math.pow(u * 2, b) : 1 - 0.5 * Math.pow((1 - u) * 2, b);
        levels.push(lo + (hi - lo) * t);
      }
      // Sample the field once; both contour passes read the same grid (contours samples these exact points).
      const res = Math.max(0.06, P.res);
      const nx = Math.max(2, Math.ceil(r.w / res));
      const ny = Math.max(2, Math.ceil(r.h / res));
      const dx = r.w / nx;
      const dy = r.h / ny;
      const grid = new Float64Array((nx + 1) * (ny + 1));
      for (let j = 0; j <= ny; j += 1) for (let i = 0; i <= nx; i += 1) grid[j * (nx + 1) + i] = f(r.x + i * dx, r.y + j * dy);
      const g = (x, y) => grid[Math.round((y - r.y) / dy) * (nx + 1) + Math.round((x - r.x) / dx)];
      const out = G.contours(g, r, res, levels, "main");
      if (P.pool && P.cut > 0) out.push(...G.contours(g, r, res, [lo - 0.004], "accent"));
      return out.map((st) => ({ ...st, pts: G.simplify(st.pts, res * 0.25) })).filter((st) => st.pts.length > 1 && G.polyLen(st.pts) > res * 3);
    },
  });

  // ---------------------------------------------------------------- morse / glyph field

  const MORSE = {
    a: ".-", b: "-...", c: "-.-.", d: "-..", e: ".", f: "..-.", g: "--.", h: "....", i: "..", j: ".---", k: "-.-", l: ".-..", m: "--",
    n: "-.", o: "---", p: ".--.", q: "--.-", r: ".-.", s: "...", t: "-", u: "..-", v: "...-", w: ".--", x: "-..-", y: "-.--", z: "--..",
    0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  };

  /** Message → a stream of marks: "." short, "-" long, " " gap. Letters are a gap apart, words three. */
  function morseStream(text) {
    const out = [];
    for (const word of String(text || "").toLowerCase().split(/\s+/).filter(Boolean)) {
      for (const ch of word) {
        const code = MORSE[ch];
        if (!code) continue;
        out.push(...code, " ");
      }
      out.push(" ", " ");
    }
    return out.length ? out : [".", "-", " "];
  }

  const EDGE_CHARS = ["6", "\\", "/", "_", "|", "'", "b", "6", "-"];
  const RAMP = [".", ":", "-", "=", "+", "|", "\\", "#"];

  G.register({
    id: "glyphfield",
    name: "Morse glyph field",
    group: "Text",
    about: "A terminal grid of short marks. Noise decides where the field is lit and which way its marks run; ragged edges break into stray glyphs. Morse mode spells your message in dots and dashes.",
    params: [
      {
        key: "content",
        label: "Marks",
        type: "select",
        def: "regions",
        options: [["regions", "Dash and bar regions"], ["morse", "Morse message"], ["ascii", "Character ramp"]],
      },
      { key: "message", label: "Message", type: "textarea", def: "light through acrylic" },
      { key: "cell", label: "Cell width", type: "num", min: 0.4, max: 3, step: 0.05, def: 0.9, unit: "mm" },
      { key: "aspect", label: "Row height", type: "num", min: 0.8, max: 3, step: 0.05, def: 1.5, hint: "× cell width" },
      { key: "scale", label: "Region size", type: "num", min: 2, max: 40, step: 0.5, def: 9, unit: "mm" },
      { key: "lit", label: "Lit share", type: "num", min: 0.05, max: 1, step: 0.01, def: 0.65, hint: "How much of the window carries marks" },
      { key: "vertical", label: "Bar share", type: "num", min: 0, max: 1, step: 0.01, def: 0.4, hint: "Share of the lit field whose marks run vertically" },
      { key: "dash", label: "Dash length", type: "num", min: 0.2, max: 1, step: 0.01, def: 0.78, hint: "× cell" },
      { key: "edges", label: "Edge glyphs", type: "bool", def: true },
      { key: "edgeRate", label: "Edge glyph rate", type: "num", min: 0, max: 1, step: 0.01, def: 0.35 },
    ],
    draw(ctx, P) {
      const r = ctx.rect;
      const nz = ctx.noise;
      const rng = ctx.rng;
      const cw = Math.max(0.3, P.cell);
      const ch = cw * Math.max(0.5, P.aspect);
      const cols = Math.max(1, Math.floor(r.w / cw));
      const rows = Math.max(1, Math.floor(r.h / ch));
      const x0 = r.x + (r.w - cols * cw) / 2;
      const y0 = r.y + (r.h - rows * ch) / 2;
      const s = 1 / Math.max(0.5, P.scale);
      const z = ctx.time * 0.8;
      // Lit / dark from one noise, vertical / horizontal from another; thresholds by rank so the shares hold.
      const lightV = [];
      const dirV = [];
      for (let j = 0; j < rows; j += 1) {
        for (let i = 0; i < cols; i += 1) {
          const cx = x0 + (i + 0.5) * cw;
          const cy = y0 + (j + 0.5) * ch;
          lightV.push(nz.fbm(cx * s, cy * s, z, 4));
          dirV.push(nz.fbm(cx * s * 0.8 + 31.7, cy * s * 0.8 + 12.9, z, 3));
        }
      }
      const rank = (arr, share) => {
        const sorted = [...arr].sort((a, b) => a - b);
        return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((1 - share) * sorted.length)))];
      };
      const litCut = P.lit >= 1 ? -Infinity : rank(lightV, Math.max(0.01, P.lit));
      const vertCut = P.vertical <= 0 ? Infinity : rank(dirV, Math.max(0.0001, P.vertical));
      const lit = (i, j) => i >= 0 && j >= 0 && i < cols && j < rows && lightV[j * cols + i] >= litCut;
      const out = [];
      const stream = P.content === "morse" ? morseStream(P.message) : null;
      let si = 0;
      const lmin = Math.min(...lightV);
      const lmax = Math.max(...lightV);
      const glyphAt = (c, cx, cy, role) => {
        out.push(...G.textStrokes(c, { x: cx, y: cy, size: ch * 0.62, align: "center", valign: "middle", font: "mono", role }));
      };
      for (let j = 0; j < rows; j += 1) {
        for (let i = 0; i < cols; i += 1) {
          if (!lit(i, j)) continue;
          const cx = x0 + (i + 0.5) * cw;
          const cy = y0 + (j + 0.5) * ch;
          const edge = !lit(i - 1, j) || !lit(i + 1, j) || !lit(i, j - 1) || !lit(i, j + 1);
          if (P.edges && edge && rng.next() < P.edgeRate) {
            glyphAt(rng.pick(EDGE_CHARS), cx, cy, "detail");
            continue;
          }
          const vert = dirV[j * cols + i] >= vertCut;
          if (P.content === "ascii") {
            const t = (lightV[j * cols + i] - litCut) / Math.max(1e-6, lmax - Math.max(lmin, litCut));
            glyphAt(RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.floor(t * RAMP.length)))], cx, cy, vert ? "accent" : "main");
            continue;
          }
          let mark = "-";
          if (stream) {
            mark = stream[si % stream.length];
            si += 1;
            if (mark === " ") continue;
          }
          const len = (mark === "." ? 0.28 : Math.max(0.2, Math.min(1, P.dash))) * (vert ? ch : cw);
          if (vert) out.push(S([[cx, cy - len / 2], [cx, cy + len / 2]], "accent"));
          else out.push(S([[cx - len / 2, cy], [cx + len / 2, cy]], "main"));
        }
      }
      return out;
    },
  });
})(window);
