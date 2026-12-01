/** Millimetre laser-slide core. No pixels except a photo's mm-per-dot scale. */
(function (global) {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  const SCORE = "#0000FF";
  const CUT = "#FF0000";
  const GUIDE = "#00FFFF";
  const HAIR = 0.1;
  const PX_MM = 25.4 / 96;

  const UNITS = {
    mm: 1,
    cm: 10,
    in: 25.4,
    pt: 25.4 / 72,
    pc: 25.4 / 6,
    px: PX_MM,
    q: 0.25,
  };

  const HOLDER = {
    cell: 49.8,
    cornerR: 4.166,
    frameW: 44,
    frameH: 35.2,
    apertureW: 36,
    apertureH: 24,
    pinBottom: { x: 0, y: -19.9, r: 1.65 },
    pinTop: { x: 0, y: 19.9, rx: 1.5, ry: 1.489 },
    pinTopHole: { x: 0, y: 19.9, r: 0.9 },
    thick: 1.9,
  };

  function defaults() {
    return {
      cell: HOLDER.cell,
      frameW: HOLDER.frameW,
      frameH: HOLDER.frameH,
      apertureW: HOLDER.apertureW,
      apertureH: HOLDER.apertureH,
      padding: 0,
      margin: 2,
      gap: 0,
      slides: 1,
      columns: 1,
      kerf: 0.2,
      kerfCompensate: false,
      scoreOnly: false,
      showGuides: true,
      guidesInFile: true,
      flipH: false,
      flipV: false,
      rotate: 0,
      orientMark: true,
      art: "trace",
      dither: "floyd",
      mmPerDot: 0.05,
      invert: false,
      contrast: 1,
      hatchMm: 0.12,
      edgeDetail: 1,
      lineSmooth: 2,
      lineLengthMm: 0.35,
      traceSimplify: 0.45,
      traceMinMm: 0.12,
      traceBlur: 0,
      hairMm: 0.1,
      previewStroke: 0.25,
      place: "fill",
      tilt: 0,
      brightness: 0,
      gamma: 1,
      black: 0,
      white: 1,
      traceRes: "auto",
    };
  }

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  /** 256-entry tone curve: levels → gamma → brightness → contrast → invert. Output 0 (black) … 1 (white). */
  function toneLut(p) {
    p = p || {};
    const lut = new Float32Array(256);
    const black = clamp01(Number.isFinite(Number(p.black)) ? Number(p.black) : 0);
    const white = clamp01(Number.isFinite(Number(p.white)) ? Number(p.white) : 1);
    const span = Math.max(1e-3, white - black);
    const gamma = Math.max(0.05, Number(p.gamma) || 1);
    const bright = Number(p.brightness) || 0;
    const contrast = Number.isFinite(Number(p.contrast)) ? Math.max(0, Number(p.contrast)) : 1;
    for (let i = 0; i < 256; i += 1) {
      let y = clamp01((i / 255 - black) / span);
      y = Math.pow(y, 1 / gamma);
      y = clamp01((y + bright - 0.5) * contrast + 0.5);
      lut[i] = p.invert ? 1 - y : y;
    }
    return lut;
  }

  /**
   * Where a W×H source sits in `dest` (mm): centre, scale (mm per source unit) and angle.
   * fit = whole source visible, fill = window fully covered (also when tilted), expand = stretch.
   * crop = { x, y } mm offset of the centre and z zoom, per frame.
   */
  function placeImage(W, H, dest, mode, tiltDeg, crop) {
    W = Math.max(W, 1e-9);
    H = Math.max(H, 1e-9);
    const angle = ((Number(tiltDeg) || 0) * Math.PI) / 180;
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    let sx;
    let sy;
    if (mode === "expand") {
      sx = dest.w / W;
      sy = dest.h / H;
    } else if (mode === "fill") {
      sx = sy = Math.max((dest.w * c + dest.h * s) / W, (dest.w * s + dest.h * c) / H);
    } else {
      sx = sy = Math.min(dest.w / (W * c + H * s), dest.h / (W * s + H * c));
    }
    const z = crop && Number(crop.z) > 0 ? Number(crop.z) : 1;
    return {
      cx: dest.x + dest.w * 0.5 + ((crop && Number(crop.x)) || 0),
      cy: dest.y + dest.h * 0.5 + ((crop && Number(crop.y)) || 0),
      sx: sx * z,
      sy: sy * z,
      angle,
    };
  }

  function fmt(n) {
    const s = n.toFixed(4).replace(/\.?0+$/, "");
    return s === "-0" ? "0" : s || "0";
  }

  function packGrid(n, colsWanted) {
    n = Math.max(1, n | 0);
    const cols = Math.max(1, Math.min(colsWanted | 0 || 1, n));
    return { cols, rows: Math.ceil(n / cols) };
  }

  /** rowGap (optional) spaces rows apart from columns; Sets mode uses gap 0 and rowGap 4. */
  function cellOrigin(i, cols, cell, gap, margin, rowGap) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const rg = rowGap == null ? gap : rowGap;
    return {
      x: margin + col * (cell + gap),
      y: margin + row * (cell + rg),
    };
  }

  /** Space between acrylic sheets in the stacked preview; each sheet saves as its own file. */
  const SHEET_SPACE = 10;

  /**
   * Holders that fit one sheetW×sheetH acrylic piece in a grid (square holders, so a grid is the
   * tightest packing). null when no sheet size is set.
   */
  function sheetFit(p) {
    const W = Number(p.sheetW);
    const H = Number(p.sheetH);
    if (!(W > 0 && H > 0)) return null;
    const pitch = p.cell + p.gap;
    const across = (len) => Math.max(0, Math.floor((len - 2 * p.margin + p.gap) / pitch + 1e-9));
    const cols = across(W);
    const rows = across(H);
    return { w: W, h: H, cols, rows, per: cols * rows };
  }

  /** Top-left of holder i: on its acrylic sheet (sheets stacked down the preview) or on the free grid. */
  function cellAt(i, n, cols, p) {
    const fit = sheetFit(p);
    if (fit && fit.per > 0) {
      const s = Math.floor(i / fit.per);
      const j = i % fit.per;
      const o = cellOrigin(j, fit.cols, p.cell, p.gap, p.margin, p.gap);
      return { x: o.x, y: o.y + s * (fit.h + SHEET_SPACE), sheet: s };
    }
    if (p.cellXY && p.cellXY[i]) return p.cellXY[i];
    return cellOrigin(i, packGrid(n, cols).cols, p.cell, p.gap, p.margin, p.rowGap);
  }

  function sheetSize(n, cols, p) {
    const fit = sheetFit(p);
    if (fit && fit.per > 0) {
      const sheets = Math.max(1, Math.ceil(Math.max(1, n) / fit.per));
      return {
        cols: fit.cols,
        rows: fit.rows,
        per: fit.per,
        sheets,
        sheetW: fit.w,
        sheetH: fit.h,
        w: fit.w,
        h: sheets * fit.h + (sheets - 1) * SHEET_SPACE,
      };
    }
    if (p.cellXY && p.cellXY.length) {
      // Explicit cell positions (Sets rows of different lengths): sheet is their bounding box.
      const xs = p.cellXY.map((o) => o.x);
      const ys = p.cellXY.map((o) => o.y);
      return {
        cols: Math.max(1, cols | 0),
        rows: new Set(ys).size,
        w: Math.max(...xs) + p.cell + p.margin,
        h: Math.max(...ys) + p.cell + p.margin,
      };
    }
    const g = packGrid(n, cols);
    return {
      cols: g.cols,
      rows: g.rows,
      w: p.margin * 2 + g.cols * p.cell + Math.max(0, g.cols - 1) * p.gap,
      h: p.margin * 2 + g.rows * p.cell + Math.max(0, g.rows - 1) * (p.rowGap == null ? p.gap : p.rowGap),
    };
  }

  function cellParams(p, i) {
    const look = p.cellLooks && p.cellLooks[i];
    return look ? Object.assign({}, p, look) : p;
  }

  function frameInCell(ox, oy, p) {
    const fx = ox + (p.cell - p.frameW) * 0.5;
    const fy = oy + (p.cell - p.frameH) * 0.5;
    const ax = fx + (p.frameW - p.apertureW) * 0.5;
    const ay = fy + (p.frameH - p.apertureH) * 0.5;
    const pad = Math.max(p.padding, 0);
    return {
      frame: { x: fx, y: fy, w: p.frameW, h: p.frameH },
      aperture: { x: ax, y: ay, w: p.apertureW, h: p.apertureH },
      inner: {
        x: ax + pad,
        y: ay + pad,
        w: Math.max(p.apertureW - 2 * pad, 0.1),
        h: Math.max(p.apertureH - 2 * pad, 0.1),
      },
    };
  }

  function fitMatrix(srcW, srcH, dest, mode) {
    srcW = Math.max(srcW, 1e-9);
    srcH = Math.max(srcH, 1e-9);
    const sxFit = dest.w / srcW;
    const syFit = dest.h / srcH;
    mode = mode === "fill" || mode === "expand" ? mode : "fit";
    if (mode === "expand") {
      return {
        mode,
        s: sxFit,
        sx: sxFit,
        sy: syFit,
        tx: dest.x,
        ty: dest.y,
        w: dest.w,
        h: dest.h,
      };
    }
    const s = mode === "fill" ? Math.max(sxFit, syFit) : Math.min(sxFit, syFit);
    const w = srcW * s;
    const h = srcH * s;
    return {
      mode,
      s,
      sx: s,
      sy: s,
      tx: dest.x + (dest.w - w) * 0.5,
      ty: dest.y + (dest.h - h) * 0.5,
      w,
      h,
    };
  }

  function clipSeg(x0, y0, x1, y1, rect) {
    const xmin = rect.x;
    const xmax = rect.x + rect.w;
    const ymin = rect.y;
    const ymax = rect.y + rect.h;
    const dx = x1 - x0;
    const dy = y1 - y0;
    let t0 = 0;
    let t1 = 1;
    const clip = (p, q) => {
      if (p === 0) return q >= 0;
      const t = q / p;
      if (p < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
      return true;
    };
    if (!clip(-dx, x0 - xmin) || !clip(dx, xmax - x0) || !clip(-dy, y0 - ymin) || !clip(dy, ymax - y0)) {
      return null;
    }
    return [
      [x0 + t0 * dx, y0 + t0 * dy],
      [x0 + t1 * dx, y0 + t1 * dy],
    ];
  }

  function clipPolyline(pts, rect, closed) {
    if (!pts || pts.length < 2) return [];
    // Join consecutive surviving segments into runs, so one stroke stays one path.
    const out = [];
    const n = closed ? pts.length : pts.length - 1;
    let run = null;
    const same = (p, q) => Math.abs(p[0] - q[0]) < 1e-9 && Math.abs(p[1] - q[1]) < 1e-9;
    for (let i = 0; i < n; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const seg = clipSeg(a[0], a[1], b[0], b[1], rect);
      if (!seg) {
        run = null;
        continue;
      }
      if (run && same(run.pts[run.pts.length - 1], seg[0])) {
        run.pts.push(seg[1]);
      } else {
        run = { pts: [seg[0], seg[1]], closed: false };
        out.push(run);
      }
      if (!same(seg[1], b)) run = null;
    }
    // A closed shape whose last run ends where the first begins becomes one run.
    if (closed && out.length > 1) {
      const first = out[0];
      const last = out[out.length - 1];
      if (same(last.pts[last.pts.length - 1], first.pts[0])) {
        last.pts.push(...first.pts.slice(1));
        out.shift();
      }
    }
    if (out.length === 1 && closed && same(out[0].pts[0], out[0].pts[out[0].pts.length - 1])) out[0].closed = true;
    return out;
  }

  function roundedRectPts(cx, cy, w, h, r, steps) {
    r = Math.min(r, w * 0.5, h * 0.5);
    steps = steps || 8;
    const x0 = cx - w * 0.5;
    const y0 = cy - h * 0.5;
    const x1 = cx + w * 0.5;
    const y1 = cy + h * 0.5;
    const pts = [];
    const arc = (acx, acy, a0, a1) => {
      for (let i = 0; i <= steps; i += 1) {
        const a = a0 + (a1 - a0) * (i / steps);
        pts.push([acx + r * Math.cos(a), acy + r * Math.sin(a)]);
      }
    };
    arc(x0 + r, y0 + r, Math.PI, Math.PI * 1.5);
    arc(x1 - r, y0 + r, Math.PI * 1.5, Math.PI * 2);
    arc(x1 - r, y1 - r, 0, Math.PI * 0.5);
    arc(x0 + r, y1 - r, Math.PI * 0.5, Math.PI);
    if (pts.length) pts.push([pts[0][0], pts[0][1]]);
    return pts;
  }

  function ellipsePts(cx, cy, rx, ry, steps) {
    steps = steps || 20;
    const pts = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = (Math.PI * 2 * i) / steps;
      pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return pts;
  }

  function stlToSheet(px, py, ox, oy, cell) {
    const h = cell * 0.5;
    return [ox + h + px, oy + h - py];
  }

  function polyPath(pts) {
    if (!pts || pts.length < 2) return "";
    let d = `M${fmt(pts[0][0])},${fmt(pts[0][1])}`;
    for (let i = 1; i < pts.length; i += 1) d += `L${fmt(pts[i][0])},${fmt(pts[i][1])}`;
    return d;
  }

  function holderInCell(ox, oy, p) {
    const cell = p.cell;
    const cx = ox + cell * 0.5;
    const cy = oy + cell * 0.5;
    const map = (pt) => stlToSheet(pt[0], pt[1], ox, oy, cell);
    const top = HOLDER.pinTop;
    const hole = HOLDER.pinTopHole;
    const bot = HOLDER.pinBottom;
    return {
      outer: roundedRectPts(cx, cy, cell, cell, HOLDER.cornerR, 8),
      pinTop: ellipsePts(top.x, top.y, top.rx, top.ry, 20).map(map),
      pinTopHole: ellipsePts(hole.x, hole.y, hole.r, hole.r, 16).map(map),
      pinBottom: ellipsePts(bot.x, bot.y, bot.r, bot.r, 16).map(map),
    };
  }
  function applyFlipRotate(w, h, rotate, flipH, flipV) {
    const r = ((rotate % 360) + 360) % 360;
    const swap = r === 90 || r === 270;
    return { w: swap ? h : w, h: swap ? w : h, rotate: r, flipH: !!flipH, flipV: !!flipV };
  }

  function gridCuts(n, cols, p) {
    cols = Math.max(1, cols);
    const loops = [];
    for (let i = 0; i < n; i += 1) {
      const cp = cellParams(p, i);
      if (cp.scoreOnly) continue;
      const o = cellAt(i, n, cols, p);
      loops.push(holderInCell(o.x, o.y, cp).outer);
    }
    return { inner: [], outer: [], rects: [], loops };
  }

  function parseLenMm(value, fallback, ref) {
    if (value == null || value === "") return fallback;
    const s = String(value).trim();
    const pct = s.match(/^([+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?)\s*%$/i);
    if (pct) {
      const n = parseFloat(pct[1]) / 100;
      return Number.isFinite(n) ? n * (ref != null ? ref : fallback) : fallback;
    }
    const m = s.match(/^([+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?)\s*(mm|cm|in|pt|pc|px|q)?$/i);
    if (!m) return fallback;
    const n = parseFloat(m[1]);
    const u = (m[2] || "").toLowerCase();
    if (!u) return n * (ref != null ? ref : PX_MM);
    return n * (UNITS[u] || PX_MM);
  }

  function hairWidth(p) {
    const n = Number(p && p.hairMm);
    return Number.isFinite(n) && n > 0 ? n : HAIR;
  }

  function stroke(color, w) {
    const sw = w == null ? HAIR : w;
    return `fill="none" fill-opacity="0" stroke="${color}" stroke-width="${fmt(sw)}" stroke-linecap="butt" stroke-linejoin="miter"`;
  }

  function svgDoc(w, h, body, hairMm) {
    const hw = hairMm == null ? HAIR : hairMm;
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n` +
      `<svg xmlns="${NS}" width="${fmt(w)}mm" height="${fmt(h)}mm" viewBox="0 0 ${fmt(w)} ${fmt(h)}" version="1.1" fill="none" fill-opacity="0" stroke-width="${fmt(hw)}">\n` +
      `<!-- mm. hairline ${fmt(hw)} mm. no fill. ${SCORE} score · ${CUT} cut · ${GUIDE} guide off · any other colour is a Generate layer (one power each) -->\n` +
      `${body}</svg>\n`
    );
  }

  function rectStrokes(x, y, w, h) {
    const x2 = x + w;
    const y2 = y + h;
    return `M${fmt(x)},${fmt(y)}L${fmt(x2)},${fmt(y)}M${fmt(x2)},${fmt(y)}L${fmt(x2)},${fmt(y2)}M${fmt(x2)},${fmt(y2)}L${fmt(x)},${fmt(y2)}M${fmt(x)},${fmt(y2)}L${fmt(x)},${fmt(y)}`;
  }

  function segsPath(segs) {
    return segs.map(([x1, y1, x2, y2]) => `M${fmt(x1)},${fmt(y1)}L${fmt(x2)},${fmt(y2)}`).join("");
  }

  function vectorLayers(n, cols, p, scorePaths) {
    const sheet = sheetSize(n, cols, p);
    const cuts = gridCuts(n, cols, p);
    const guides = [];
    const marks = [];
    for (let i = 0; i < n; i += 1) {
      const cp = cellParams(p, i);
      const o = cellAt(i, n, cols, p);
      const fr = frameInCell(o.x, o.y, cp);
      const hold = holderInCell(o.x, o.y, cp);
      const showGuide = p.forPreview ? cp.showGuides : cp.guidesInFile;
      if (showGuide) {
        const f = fr.frame;
        const a = fr.aperture;
        guides.push(
          `<path d="${rectStrokes(f.x, f.y, f.w, f.h)}" ${stroke(GUIDE, hairWidth(cp))}/>` +
            `<path d="${rectStrokes(a.x, a.y, a.w, a.h)}" ${stroke(GUIDE, hairWidth(cp))}/>`
        );
      }
      if (cp.orientMark) {
        marks.push(`<path d="${polyPath(hold.pinTop)}" ${stroke(SCORE, hairWidth(cp))}/>`);
        marks.push(`<path d="${polyPath(hold.pinTopHole)}" ${stroke(SCORE, hairWidth(cp))}/>`);
        marks.push(`<path d="${polyPath(hold.pinBottom)}" ${stroke(SCORE, hairWidth(cp))}/>`);
      }
    }
    if (sheet.sheets && (p.forPreview ? p.showGuides : p.guidesInFile)) {
      // Acrylic sheet edge as a guide (output off), so the file lines up with the material.
      for (let s = 0; s < sheet.sheets; s += 1) {
        guides.push(`<path d="${rectStrokes(0, s * (sheet.sheetH + SHEET_SPACE), sheet.sheetW, sheet.sheetH)}" ${stroke(GUIDE, hairWidth(p))}/>`);
      }
    }
    let body = "";
    const scoreD = (scorePaths || []).join("") + marks.join("");
    const hw = hairWidth(p);
    if (guides.length) {
      body += `<g id="guides" ${stroke(GUIDE, hw)}>${guides.join("")}</g>\n`;
    }
    body += `<g id="score" ${stroke(SCORE, hw)}>${scoreD}</g>\n`;
    if (cuts.loops && cuts.loops.length) {
        body += `<g id="cuts-outer" ${stroke(CUT, hw)}>`;
        for (const loop of cuts.loops) body += `<path d="${polyPath(loop)}" ${stroke(CUT, hw)}/>`;
        body += `</g>\n`;
      } else if (cuts.rects.length) {
        body += `<g id="cuts-outer" ${stroke(CUT, hw)}>`;
        for (const r of cuts.rects) {
          body += `<path d="${rectStrokes(r.x, r.y, r.w, r.h)}" ${stroke(CUT, hw)}/>`;
        }
        body += `</g>\n`;
      } else {
        if (cuts.inner.length) {
          body += `<g id="cuts-inner" ${stroke(CUT, hw)}><path d="${segsPath(cuts.inner)}" ${stroke(CUT, hw)}/></g>\n`;
        }
        if (cuts.outer.length) {
          body += `<g id="cuts-outer" ${stroke(CUT, hw)}><path d="${segsPath(cuts.outer)}" ${stroke(CUT, hw)}/></g>\n`;
        }
    }
    return { svg: svgDoc(sheet.w, sheet.h, body, hw), sheet, cuts, cols: sheet.cols };
  }

  /** Generate colours as their own DXF layers (C_RRGGBB), with the nearest AutoCAD colour and the exact RGB. */
  const ACI = [[1, 255, 0, 0], [2, 255, 255, 0], [3, 0, 255, 0], [4, 0, 255, 255], [5, 0, 0, 255], [6, 255, 0, 255], [7, 0, 0, 0], [8, 128, 128, 128], [9, 192, 192, 192], [30, 255, 127, 0], [40, 255, 191, 0], [250, 51, 51, 51]];
  function dxfLayerName(color) {
    if (!color || color.toUpperCase() === SCORE) return "SCORE";
    if (color.toUpperCase() === CUT) return "CUT_OUTER";
    return `C_${color.replace("#", "").toUpperCase()}`;
  }
  function dxfColorLayers(polylines) {
    const seen = new Set();
    const out = [];
    for (const pl of polylines || []) {
      const name = dxfLayerName(pl.color);
      if (seen.has(name) || name === "SCORE" || name === "CUT_OUTER") continue;
      seen.add(name);
      const hex = name.slice(2);
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      let best = ACI[0];
      for (const c of ACI) if ((c[1] - r) ** 2 + (c[2] - g) ** 2 + (c[3] - b) ** 2 < (best[1] - r) ** 2 + (best[2] - g) ** 2 + (best[3] - b) ** 2) best = c;
      out.push("0", "LAYER", "2", name, "70", "0", "62", String(best[0]), "420", String((r << 16) | (g << 8) | b), "6", "CONTINUOUS");
    }
    return out;
  }

  function dxfFromCutsAndLines(n, cols, p, polylines) {
    const sheet = sheetSize(n, cols, p);
    const cuts = gridCuts(n, cols, p);
    const chunks = [
      "0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4",
      "0", "ENDSEC", "0", "SECTION", "2", "TABLES",
      "0", "TABLE", "2", "LAYER", "70", "4",
      "0", "LAYER", "2", "SCORE", "70", "0", "62", "5", "6", "CONTINUOUS",
      "0", "LAYER", "2", "CUT_INNER", "70", "0", "62", "1", "6", "CONTINUOUS",
      "0", "LAYER", "2", "CUT_OUTER", "70", "0", "62", "1", "6", "CONTINUOUS",
      "0", "LAYER", "2", "GUIDE", "70", "0", "62", "4", "6", "CONTINUOUS",
      ...dxfColorLayers(polylines),
      "0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES",
    ];
    const poly = (pts, closed, layer) => {
      if (!pts || pts.length < 2) return;
      chunks.push("0", "LWPOLYLINE", "8", layer, "90", String(pts.length), "70", closed ? "1" : "0");
      // DXF is Y-up; the sheet is Y-down like the SVG. Flip so the DXF is not upside down.
      for (const [x, y] of pts) {
        chunks.push("10", x.toFixed(4), "20", (sheet.h - y).toFixed(4));
      }
    };
    const seg = (x1, y1, x2, y2, layer) => poly([[x1, y1], [x2, y2]], false, layer);
    for (const pl of polylines || []) poly(pl.pts, pl.closed, dxfLayerName(pl.color));
    for (const loop of cuts.loops || []) poly(loop, false, "CUT_OUTER");
    chunks.push("0", "ENDSEC", "0", "EOF", "");
    return { dxf: chunks.join("\n"), sheet };
  }

  function calibrationJob(p) {
    const n = 1;
    const cols = 1;
    const o = cellOrigin(0, 1, p.cell, 0, p.margin);
    const x = o.x + 5;
    const y = o.y + 6;
    let ruler = "";
    const previewLines = [{ pts: [[x, y], [x + 10, y]], closed: false }];
    for (let i = 0; i <= 10; i += 1) {
      const tick = i % 5 === 0 ? 3.5 : 2;
      ruler += `M${fmt(x + i)},${fmt(y)}v${tick}`;
      previewLines.push({ pts: [[x + i, y], [x + i, y + tick]], closed: false });
    }
    ruler += `M${fmt(x)},${fmt(y)}h10`;
    const score = [`<path d="${ruler}" ${stroke(SCORE, hairWidth(p))}/>`];
    const job = vectorLayers(n, cols, { ...p, showGuides: true, guidesInFile: true, scoreOnly: false, orientMark: true }, score);
    job.score = score;
    job.previewLines = previewLines;
    job.labels = [{ x: x, y: y + 7, text: "10 mm" }];
    return job;
  }

  function testMatrixJob(p) {
    const spacings = [0.1, 0.15, 0.2, 0.25, 0.3, 0.4];
    const n = spacings.length;
    const cols = 3;
    const score = [];
    const previewLines = [];
    const labels = [];
    const { cols: c } = packGrid(n, cols);
    for (let i = 0; i < n; i += 1) {
      const o = cellOrigin(i, c, p.cell, p.gap, p.margin);
      const fr = frameInCell(o.x, o.y, p);
      const inn = fr.inner;
      const sp = spacings[i];
      let d = "";
      const x0 = inn.x + 2;
      for (let y = inn.y + 2; y <= inn.y + inn.h - 2; y += sp) {
        d += `M${fmt(x0)},${fmt(y)}h${fmt(inn.w - 4)}`;
        previewLines.push({ pts: [[x0, y], [x0 + (inn.w - 4), y]], closed: false });
      }
      const kerf = 8;
      const kx = inn.x + inn.w - kerf - 2;
      const ky = inn.y + 2;
      d += `M${fmt(kx)},${fmt(ky)}h${fmt(kerf)}M${fmt(kx + kerf)},${fmt(ky)}v${fmt(kerf)}M${fmt(kx + kerf)},${fmt(ky + kerf)}h${fmt(-kerf)}M${fmt(kx)},${fmt(ky + kerf)}v${fmt(-kerf)}`;
      previewLines.push(
        { pts: [[kx, ky], [kx + kerf, ky]], closed: false },
        { pts: [[kx + kerf, ky], [kx + kerf, ky + kerf]], closed: false },
        { pts: [[kx + kerf, ky + kerf], [kx, ky + kerf]], closed: false },
        { pts: [[kx, ky + kerf], [kx, ky]], closed: false }
      );
      score.push(`<!-- hatch ${sp} mm -->`);
      score.push(`<path d="${d}" ${stroke(SCORE, hairWidth(p))}/>`);
      labels.push({ x: inn.x + 2, y: inn.y + inn.h - 2, text: `${sp} mm` });
    }
    const job = vectorLayers(n, cols, { ...p, slides: n, columns: cols, showGuides: true, guidesInFile: false }, score);
    job.score = score;
    job.previewLines = previewLines;
    job.labels = labels;
    return job;
  }

  function grayAt(data, i, contrast, invert) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    let y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    y = Math.min(1, Math.max(0, (y - 0.5) * contrast + 0.5));
    if (invert) y = 1 - y;
    return y;
  }

  function ditherGray(gray, w, h, kind) {
    const out = new Uint8Array(w * h);
    const buf = Float32Array.from(gray);
    const fs = [
      [1, 0, 7 / 16],
      [-1, 1, 3 / 16],
      [0, 1, 5 / 16],
      [1, 1, 1 / 16],
    ];
    const atk = [
      [1, 0, 1 / 8],
      [2, 0, 1 / 8],
      [-1, 1, 1 / 8],
      [0, 1, 1 / 8],
      [1, 1, 1 / 8],
      [0, 2, 1 / 8],
    ];
    const taps = kind === "atkinson" ? atk : fs;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        const old = buf[i];
        const next = old < 0.5 ? 0 : 1;
        out[i] = next ? 255 : 0;
        const err = old - next;
        for (const [dx, dy, k] of taps) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          buf[ny * w + nx] += err * k;
        }
      }
    }
    return out;
  }

  const N8 = [
    [-1, -1],
    [-1, 0],
    [-1, 1],
    [0, -1],
    [0, 1],
    [1, -1],
    [1, 0],
    [1, 1],
  ];

  function blurGray(src, w, h) {
    const k = [0.25, 0.5, 0.25];
    const tmp = new Float32Array(src.length);
    const out = new Float32Array(src.length);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let s = 0;
        for (let i = -1; i <= 1; i += 1) {
          const xx = Math.min(w - 1, Math.max(0, x + i));
          s += src[y * w + xx] * k[i + 1];
        }
        tmp[y * w + x] = s;
      }
    }
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let s = 0;
        for (let i = -1; i <= 1; i += 1) {
          const yy = Math.min(h - 1, Math.max(0, y + i));
          s += tmp[yy * w + x] * k[i + 1];
        }
        out[y * w + x] = s;
      }
    }
    return out;
  }

  function cannyEdges(gray, w, h, detail, blurPass) {
    let src = blurGray(gray, w, h);
    const extra = Math.min(3, Math.max(0, blurPass | 0));
    for (let p = 0; p < extra; p += 1) src = blurGray(src, w, h);
    const mag = new Float32Array(w * h);
    const dir = new Uint8Array(w * h);
    let maxMag = 1e-6;
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x;
        const gx =
          -src[i - w - 1] +
          src[i - w + 1] -
          2 * src[i - 1] +
          2 * src[i + 1] -
          src[i + w - 1] +
          src[i + w + 1];
        const gy =
          -src[i - w - 1] -
          2 * src[i - w] -
          src[i - w + 1] +
          src[i + w - 1] +
          2 * src[i + w] +
          src[i + w + 1];
        const m2 = gx * gx + gy * gy;
        mag[i] = m2;
        if (m2 > maxMag) maxMag = m2;
        const ax = gx < 0 ? -gx : gx;
        const ay = gy < 0 ? -gy : gy;
        dir[i] = ax > ay * 2.414 ? 0 : ay > ax * 2.414 ? 2 : gx * gy >= 0 ? 1 : 3;
      }
    }
    const det = Math.max(0.05, Number(detail) || 1);
    const high = maxMag * (0.08 / (0.12 + det));
    const low = high * 0.22;
    const nms = new Float32Array(w * h);
    // Neighbours along the gradient. dir 1 = gx·gy ≥ 0 → gradient points down-right (y is down),
    // so compare (x−1,y−1)/(x+1,y+1); dir 3 is the other diagonal.
    const off = [
      [-1, 0, 1, 0],
      [-1, -1, 1, 1],
      [0, -1, 0, 1],
      [-1, 1, 1, -1],
    ];
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x;
        const m = mag[i];
        if (m < low) continue;
        const o = off[dir[i]];
        const a = mag[(y + o[1]) * w + (x + o[0])];
        const b = mag[(y + o[3]) * w + (x + o[2])];
        // Strict on one side so a two-pixel plateau keeps one pixel, not both.
        if (m > a && m >= b) nms[i] = m;
      }
    }
    const mark = new Uint8Array(w * h);
    const stack = [];
    for (let i = 0; i < nms.length; i += 1) {
      if (nms[i] >= high) {
        mark[i] = 2;
        stack.push(i);
      } else if (nms[i] >= low) mark[i] = 1;
    }
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i / w) | 0;
      for (const [dy, dx] of N8) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mark[j] === 1) {
          mark[j] = 2;
          stack.push(j);
        }
      }
    }
    const edges = new Uint8Array(w * h);
    for (let i = 0; i < mark.length; i += 1) if (mark[i] === 2) edges[i] = 1;
    return edges;
  }

  /** Edge strength 0…1 per pixel with the Canny thresholds (same scale) that Detail sets. For the Edges view. */
  function edgeStrength(gray, w, h, detail, blurPass) {
    let src = blurGray(gray, w, h);
    const extra = Math.min(3, Math.max(0, blurPass | 0));
    for (let p = 0; p < extra; p += 1) src = blurGray(src, w, h);
    const mag = new Float32Array(w * h);
    let maxMag = 1e-6;
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x;
        const gx = -src[i - w - 1] + src[i - w + 1] - 2 * src[i - 1] + 2 * src[i + 1] - src[i + w - 1] + src[i + w + 1];
        const gy = -src[i - w - 1] - 2 * src[i - w] - src[i - w + 1] + src[i + w - 1] + 2 * src[i + w] + src[i + w + 1];
        const m2 = gx * gx + gy * gy;
        mag[i] = m2;
        if (m2 > maxMag) maxMag = m2;
      }
    }
    const det = Math.max(0.05, Number(detail) || 1);
    const high = maxMag * (0.08 / (0.12 + det));
    const low = high * 0.22;
    const inv = 1 / Math.sqrt(maxMag);
    for (let i = 0; i < mag.length; i += 1) mag[i] = Math.sqrt(mag[i]) * inv;
    return { mag, hi: Math.sqrt(high / maxMag), lo: Math.sqrt(low / maxMag) };
  }

  function rdpPts(pts, eps) {
    if (!pts || pts.length < 3) return pts || [];
    const sq = eps * eps;
    const dist2 = (a, b, p) => {
      const x = b[0] - a[0];
      const y = b[1] - a[1];
      const l = x * x + y * y;
      if (l < 1e-12) {
        const dx = p[0] - a[0];
        const dy = p[1] - a[1];
        return dx * dx + dy * dy;
      }
      let t = ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l;
      t = Math.max(0, Math.min(1, t));
      const dx = p[0] - (a[0] + t * x);
      const dy = p[1] - (a[1] + t * y);
      return dx * dx + dy * dy;
    };
    const rec = (lo, hi, keep) => {
      let maxd = -1;
      let idx = -1;
      for (let i = lo + 1; i < hi; i += 1) {
        const d = dist2(pts[lo], pts[hi], pts[i]);
        if (d > maxd) {
          maxd = d;
          idx = i;
        }
      }
      if (maxd > sq && idx >= 0) {
        rec(lo, idx, keep);
        rec(idx, hi, keep);
      } else keep.push(pts[hi]);
    };
    const keep = [pts[0]];
    rec(0, pts.length - 1, keep);
    return keep;
  }

  // Orthogonal steps first so staircase corner pixels are walked, not orphaned.
  const N8_WALK = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  /** Every edge pixel lands in exactly one chain. Chains walk through junctions; branches become their own chains. */
  function walkEdges(img, w, h) {
    const n = w * h;
    const deg = new Uint8Array(n);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        if (!img[i]) continue;
        let d = 0;
        for (const [dx, dy] of N8_WALK) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (img[ny * w + nx]) d += 1;
        }
        deg[i] = d;
      }
    }
    const visited = new Uint8Array(n);
    const chains = [];
    const nextFrom = (x, y, pdx, pdy) => {
      // Prefer the unvisited neighbour that keeps the current heading.
      let best = null;
      let bestScore = -Infinity;
      for (const [dx, dy] of N8_WALK) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!img[j] || visited[j]) continue;
        const ortho = dx === 0 || dy === 0 ? 0.5 : 0;
        const score = (pdx || pdy ? (dx * pdx + dy * pdy) / Math.hypot(dx, dy) / Math.hypot(pdx, pdy) : 0) + ortho;
        if (score > bestScore) {
          bestScore = score;
          best = [nx, ny];
        }
      }
      return best;
    };
    const extend = (chain) => {
      for (;;) {
        const cur = chain[chain.length - 1];
        const prev = chain.length > 1 ? chain[chain.length - 2] : cur;
        const nxt = nextFrom(cur[0], cur[1], cur[0] - prev[0], cur[1] - prev[1]);
        if (!nxt) return;
        visited[nxt[1] * w + nxt[0]] = 1;
        chain.push(nxt);
      }
    };
    const startWalk = (x, y) => {
      visited[y * w + x] = 1;
      const fwd = [[x, y]];
      extend(fwd);
      const back = [[x, y]];
      extend(back);
      const chain = back.reverse().concat(fwd.slice(1));
      if (chain.length >= 2) {
        const a = chain[0];
        const b = chain[chain.length - 1];
        const closed = chain.length >= 4 && Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;
        if (closed) chain.push([a[0], a[1]]);
        chains.push({ pts: chain, closed });
      }
    };
    for (let i = 0; i < n; i += 1) {
      if (img[i] && !visited[i] && deg[i] === 1) startWalk(i % w, (i / w) | 0);
    }
    for (let i = 0; i < n; i += 1) {
      if (img[i] && !visited[i] && deg[i] > 0) startWalk(i % w, (i / w) | 0);
    }
    return chains;
  }

  function polylineLen(pts) {
    let n = 0;
    for (let i = 1; i < pts.length; i += 1) {
      n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    }
    return n;
  }

  function chaikinOnce(pts, closed) {
    if (!pts || pts.length < 3) return pts;
    const n = pts.length;
    const out = [];
    if (!closed) out.push([pts[0][0], pts[0][1]]);
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
      out.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) out.push([pts[n - 1][0], pts[n - 1][1]]);
    return out;
  }

  function laplacianOnce(pts, closed, t) {
    const n = pts.length;
    if (n < 3 || t <= 0) return pts;
    const out = new Array(n);
    for (let i = 0; i < n; i += 1) {
      if (!closed && (i === 0 || i === n - 1)) {
        out[i] = [pts[i][0], pts[i][1]];
        continue;
      }
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      const mx = (prev[0] + next[0]) * 0.5;
      const my = (prev[1] + next[1]) * 0.5;
      out[i] = [pts[i][0] + (mx - pts[i][0]) * t, pts[i][1] + (my - pts[i][1]) * t];
    }
    return out;
  }

  function smoothPolyline(pts, closed, amount, rdpEps) {
    const a = Number(amount) || 0;
    if (a < 0.04 || !pts || pts.length < 3) return pts;
    let cur = pts;
    const laps = Math.min(14, 1 + Math.floor(a));
    const t = Math.min(0.72, 0.16 + a * 0.028);
    for (let i = 0; i < laps; i += 1) cur = laplacianOnce(cur, closed, t);
    const cuts = Math.min(6, Math.floor(a / 3.5));
    for (let i = 0; i < cuts; i += 1) cur = chaikinOnce(cur, closed);
    const eps = rdpEps != null ? rdpEps : 0.18 + a * 0.02;
    return rdpPts(cur, eps);
  }

  /** Weld open polylines whose ends are within `gap` (pixel coords). One spatial pass. */
  function mergePolylinesByGap(openLines, gap) {
    const g = Math.max(0, Number(gap) || 0);
    const n = openLines.length;
    if (g < 0.5 || n < 2) {
      return openLines.map((ln) => ({ pts: ln.pts.slice(), closed: false }));
    }

    const gap2 = g * g;
    const inv = 1 / g;
    const pool = openLines;
    const buckets = new Map();
    const ends = new Array(n * 2);
    for (let i = 0; i < n; i += 1) {
      const pts = pool[i].pts;
      const s = pts[0];
      const e = pts[pts.length - 1];
      ends[i * 2] = { i, end: "start", x: s[0], y: s[1] };
      ends[i * 2 + 1] = { i, end: "end", x: e[0], y: e[1] };
    }
    for (let k = 0; k < ends.length; k += 1) {
      const p = ends[k];
      const key = `${(p.x * inv) | 0},${(p.y * inv) | 0}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(k);
    }

    const pairs = [];
    const pairCap = Math.min(24000, n * 8);
    for (let k = 0; k < ends.length && pairs.length < pairCap; k += 1) {
      const p = ends[k];
      const cx = (p.x * inv) | 0;
      const cy = (p.y * inv) | 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const list = buckets.get(`${cx + dx},${cy + dy}`);
          if (!list) continue;
          for (let u = 0; u < list.length; u += 1) {
            const t = list[u];
            if (t <= k) continue;
            const q = ends[t];
            if (q.i === p.i) continue;
            const d2 = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
            if (d2 <= gap2) pairs.push({ a: k, b: t, d2 });
          }
        }
      }
    }
    pairs.sort((a, b) => a.d2 - b.d2);

    const used = new Uint8Array(ends.length);
    const link = new Array(n);
    for (let i = 0; i < n; i += 1) link[i] = { start: null, end: null };
    for (let p = 0; p < pairs.length; p += 1) {
      const pr = pairs[p];
      if (used[pr.a] || used[pr.b]) continue;
      const A = ends[pr.a];
      const B = ends[pr.b];
      used[pr.a] = 1;
      used[pr.b] = 1;
      link[A.i][A.end] = { j: B.i, jEnd: B.end };
      link[B.i][B.end] = { j: A.i, jEnd: A.end };
    }

    const seen = new Uint8Array(n);
    const out = [];
    const walk = (startI, enterEnd) => {
      const pts = [];
      let i = startI;
      let from = enterEnd;
      while (i >= 0 && !seen[i]) {
        seen[i] = 1;
        const seg = pool[i].pts;
        if (from === "end") {
          for (let p = seg.length - 1; p >= 0; p -= 1) pts.push(seg[p]);
        } else {
          for (let p = 0; p < seg.length; p += 1) pts.push(seg[p]);
        }
        const leave = from === "start" ? "end" : "start";
        const nxt = link[i][leave];
        if (!nxt) break;
        i = nxt.j;
        from = nxt.jEnd;
      }
      return pts;
    };

    for (let i = 0; i < n; i += 1) {
      if (seen[i]) continue;
      if (!link[i].start) out.push({ pts: walk(i, "start"), closed: false });
      else if (!link[i].end) out.push({ pts: walk(i, "end"), closed: false });
    }
    for (let i = 0; i < n; i += 1) {
      if (seen[i]) continue;
      out.push({ pts: walk(i, "start"), closed: true });
    }
    return out;
  }

  function traceLineArt(gray, w, h, origin) {
    origin = origin || {};
    const mm = origin.mmPerDot || 0.04;
    const detail = origin.detail ?? origin.edgeDetail ?? 1;
    const ox = origin.x || 0;
    const oy = origin.y || 0;
    const gapMm =
      origin.lineLengthMm != null
        ? Math.max(0, Number(origin.lineLengthMm) || 0)
        : Math.max(0, Number(origin.minLineMm) || 0);
    const simplifyPx = Math.min(2, Math.max(0.05, Number(origin.traceSimplify) || 0.45));
    const minPathMm = Math.max(0, Number(origin.traceMinMm) || 0.12);
    const smoothAmt = Number(origin.smooth ?? origin.lineSmooth) || 0;
    const blurPass = Math.min(3, Math.max(0, origin.traceBlur | 0));
    const edges = cannyEdges(gray, w, h, detail, blurPass);
    const raw = walkEdges(edges, w, h);
    const openRaw = [];
    const closedRaw = [];
    for (const chain of raw) {
      if (chain.closed) closedRaw.push(chain);
      else if (chain.pts.length >= 2 && polylineLen(chain.pts) >= 1.5) openRaw.push(chain);
    }
    const gapPx = gapMm / mm;
    const welded = mergePolylinesByGap(
      openRaw.map((c) => ({ pts: c.pts, closed: false })),
      gapPx
    );
    const smoothRdp = Math.max(0.02, (0.18 + smoothAmt * 0.02) * mm);
    const minPathPx = minPathMm / mm;
    const out = [];
    for (const ln of welded) {
      let pix = rdpPts(ln.pts, simplifyPx);
      if (pix.length < 2) continue;
      if (polylineLen(pix) * mm < minPathMm) continue;
      const pts = pix.map(([x, y]) => [ox + x * mm, oy + y * mm]);
      pix = smoothPolyline(pts, false, smoothAmt, smoothRdp);
      if (pix.length >= 2 && polylineLen(pix) >= minPathMm) out.push({ pts: pix, closed: false });
    }
    for (const chain of closedRaw) {
      let pix = rdpPts(chain.pts, simplifyPx);
      if (pix.length < 2) continue;
      if (polylineLen(pix) < minPathPx) continue;
      const pts = pix.map(([x, y]) => [ox + x * mm, oy + y * mm]);
      pix = smoothPolyline(pts, true, smoothAmt, smoothRdp);
      if (pix.length >= 2) out.push({ pts: pix, closed: true });
    }
    return out;
  }

  /** Score paths; a line with its own `color` (Generate layers) keeps it, so each colour is its own laser layer. */
  function polylinesToScore(lines, hairMm) {
    const paths = [];
    const w = hairMm == null ? HAIR : hairMm;
    for (const ln of lines || []) {
      const d = pathFromPts(ln.pts);
      if (d) paths.push(`<path d="${d}" ${stroke(ln.color || SCORE, w)}/>`);
    }
    return paths;
  }

  function hatchLines(gray, w, h, mmPerDot, spacingMm, origin) {
    const step = Math.max(1, Math.round(spacingMm / mmPerDot));
    const lines = [];
    for (let y = 0; y < h; y += step) {
      let run = null;
      let err = 0;
      for (let x = 0; x <= w; x += 1) {
        let on = false;
        if (x < w) {
          const v = gray[y * w + x] + err;
          const next = v < 0.5 ? 0 : 1;
          err = v - next;
          on = next === 0;
        }
        if (on && run == null) run = x;
        if (!on && run != null) {
          lines.push({
            pts: [
              [origin.x + run * mmPerDot, origin.y + y * mmPerDot],
              [origin.x + x * mmPerDot, origin.y + y * mmPerDot],
            ],
            closed: false,
          });
          run = null;
        }
      }
    }
    return lines;
  }

  function packBmp1Bit(bits, w, h, mmPerDot) {
    const rowBytes = ((w + 31) >> 5) << 2;
    const pixels = new Uint8Array(rowBytes * h);
    for (let y = 0; y < h; y += 1) {
      const dest = (h - 1 - y) * rowBytes;
      for (let x = 0; x < w; x += 1) {
        const on = bits[y * w + x] ? 1 : 0;
        if (on) pixels[dest + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    const header = 14 + 40 + 8;
    const buf = new ArrayBuffer(header + pixels.length);
    const v = new DataView(buf);
    const u = new Uint8Array(buf);
    v.setUint8(0, 0x42);
    v.setUint8(1, 0x4d);
    v.setUint32(2, buf.byteLength, true);
    v.setUint32(10, header, true);
    v.setUint32(14, 40, true);
    v.setInt32(18, w, true);
    v.setInt32(22, h, true);
    v.setUint16(26, 1, true);
    v.setUint16(28, 1, true);
    v.setUint32(34, pixels.length, true);
    // Resolution, so LaserWork / LightBurn import the bitmap at its real size in mm.
    const ppm = Math.round(1000 / Math.max(1e-6, Number(mmPerDot) || 0.05));
    v.setInt32(38, ppm, true);
    v.setInt32(42, ppm, true);
    v.setUint32(46, 2, true);
    u[54] = 0;
    u[55] = 0;
    u[56] = 0;
    u[57] = 0;
    u[58] = 255;
    u[59] = 255;
    u[60] = 255;
    u[61] = 0;
    u.set(pixels, header);
    return new Blob([buf], { type: "image/bmp" });
  }

  function bitsToImageData(bits, w, h) {
    const img = new ImageData(w, h);
    for (let i = 0; i < bits.length; i += 1) {
      const v = bits[i] ? 255 : 0;
      const j = i * 4;
      img.data[j] = v;
      img.data[j + 1] = v;
      img.data[j + 2] = v;
      img.data[j + 3] = 255;
    }
    return img;
  }

  async function imageDataPngHref(imageData) {
    const c = document.createElement("canvas");
    c.width = imageData.width;
    c.height = imageData.height;
    c.getContext("2d").putImageData(imageData, 0, 0);
    return c.toDataURL("image/png");
  }

  const SKIP_SVG = /^(defs|clipPath|mask|marker|symbol|pattern|linearGradient|radialGradient|filter|metadata|style|script|title|desc|namedview|cursor|font|font-face)$/i;
  const SHAPE_SVG = /^(path|line|rect|polyline|polygon|circle|ellipse)$/i;
  let samplerPath = null;

  function identAff() {
    return [1, 0, 0, 1, 0, 0];
  }

  function mulAff(A, B) {
    return [
      A[0] * B[0] + A[2] * B[1],
      A[1] * B[0] + A[3] * B[1],
      A[0] * B[2] + A[2] * B[3],
      A[1] * B[2] + A[3] * B[3],
      A[0] * B[4] + A[2] * B[5] + A[4],
      A[1] * B[4] + A[3] * B[5] + A[5],
    ];
  }

  function applyAff(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  function parseTransform(str) {
    let m = identAff();
    if (!str) return m;
    const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
    let match;
    while ((match = re.exec(str))) {
      const kind = match[1].toLowerCase();
      const n = match[2]
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter((v) => Number.isFinite(v));
      let next = identAff();
      if (kind === "matrix" && n.length >= 6) next = [n[0], n[1], n[2], n[3], n[4], n[5]];
      else if (kind === "translate") next = [1, 0, 0, 1, n[0] || 0, n[1] || 0];
      else if (kind === "scale") {
        const sx = n[0];
        const sy = n.length > 1 ? n[1] : sx;
        next = [sx, 0, 0, sy, 0, 0];
      } else if (kind === "rotate") {
        const a = ((n[0] || 0) * Math.PI) / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        next = [c, s, -s, c, 0, 0];
        if (n.length >= 3) {
          const cx = n[1];
          const cy = n[2];
          next = mulAff([1, 0, 0, 1, cx, cy], mulAff(next, [1, 0, 0, 1, -cx, -cy]));
        }
      } else if (kind === "skewx") next = [1, 0, Math.tan(((n[0] || 0) * Math.PI) / 180), 1, 0, 0];
      else if (kind === "skewy") next = [1, Math.tan(((n[0] || 0) * Math.PI) / 180), 0, 1, 0, 0];
      m = mulAff(m, next);
    }
    return m;
  }

  function accumulatedTransform(el, root) {
    const chain = [];
    for (let n = el; n; n = n.parentNode) {
      if (n.nodeType !== 1) break;
      chain.push(n);
      if (n === root) break;
    }
    let m = identAff();
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const n = chain[i];
      if (n !== root && n.localName === "svg") {
        const x = parseFloat(n.getAttribute("x") || 0) || 0;
        const y = parseFloat(n.getAttribute("y") || 0) || 0;
        if (x || y) m = mulAff(m, [1, 0, 0, 1, x, y]);
      }
      m = mulAff(m, parseTransform(n.getAttribute("transform")));
    }
    return m;
  }

  function ensureSampler() {
    if (samplerPath && samplerPath.isConnected) return samplerPath;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
    samplerPath = document.createElementNS(NS, "path");
    svg.appendChild(samplerPath);
    document.body.appendChild(svg);
    return samplerPath;
  }

  function samplePath(d, aff, stepUser) {
    if (!d || !String(d).trim()) return [];
    const path = ensureSampler();
    path.setAttribute("d", d);
    const pts = [];
    try {
      const len = path.getTotalLength();
      if (!Number.isFinite(len) || len <= 0) return pts;
      const step = Math.max(stepUser || 0.25, len / 5000);
      for (let t = 0; t <= len + 1e-9; t += step) {
        const pt = path.getPointAtLength(Math.min(t, len));
        pts.push(applyAff(aff, pt.x, pt.y));
      }
    } catch {
      /* invalid d */
    }
    return pts;
  }

  function pathFromPts(pts) {
    if (!pts || pts.length < 2) return "";
    let d = `M${fmt(pts[0][0])},${fmt(pts[0][1])}`;
    for (let i = 1; i < pts.length; i += 1) d += `L${fmt(pts[i][0])},${fmt(pts[i][1])}`;
    return d;
  }

  function shapeToD(el) {
    const name = el.localName;
    if (name === "path") return el.getAttribute("d") || "";
    if (name === "rect") {
      const x = parseFloat(el.getAttribute("x") || 0) || 0;
      const y = parseFloat(el.getAttribute("y") || 0) || 0;
      const w = parseFloat(el.getAttribute("width") || 0);
      const h = parseFloat(el.getAttribute("height") || 0);
      if (!(w > 0) || !(h > 0)) return "";
      const rx = Math.min(Math.max(parseFloat(el.getAttribute("rx") || 0) || 0, 0), w / 2);
      const ry = Math.min(Math.max(parseFloat(el.getAttribute("ry") || el.getAttribute("rx") || 0) || 0, 0), h / 2);
      if (rx <= 0 && ry <= 0) return `M${x},${y}h${w}v${h}h${-w}z`;
      return `M${x + rx},${y}h${w - 2 * rx}a${rx},${ry} 0 0 1 ${rx},${ry}v${h - 2 * ry}a${rx},${ry} 0 0 1 ${-rx},${ry}h${-(w - 2 * rx)}a${rx},${ry} 0 0 1 ${-rx},${-ry}v${-(h - 2 * ry)}a${rx},${ry} 0 0 1 ${rx},${-ry}z`;
    }
    if (name === "line") {
      return `M${el.getAttribute("x1") || 0},${el.getAttribute("y1") || 0}L${el.getAttribute("x2") || 0},${el.getAttribute("y2") || 0}`;
    }
    if (name === "polyline" || name === "polygon") {
      const nums = (el.getAttribute("points") || "")
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter((n) => !Number.isNaN(n));
      if (nums.length < 4) return "";
      let d = `M${nums[0]},${nums[1]}`;
      for (let i = 2; i < nums.length; i += 2) d += `L${nums[i]},${nums[i + 1]}`;
      if (name === "polygon") d += "z";
      return d;
    }
    if (name === "circle") {
      const cx = parseFloat(el.getAttribute("cx") || 0) || 0;
      const cy = parseFloat(el.getAttribute("cy") || 0) || 0;
      const r = parseFloat(el.getAttribute("r") || 0);
      if (!(r > 0)) return "";
      return `M${cx - r},${cy}a${r},${r} 0 1 0 ${r * 2},0a${r},${r} 0 1 0 ${-r * 2},0z`;
    }
    if (name === "ellipse") {
      const cx = parseFloat(el.getAttribute("cx") || 0) || 0;
      const cy = parseFloat(el.getAttribute("cy") || 0) || 0;
      const rx = parseFloat(el.getAttribute("rx") || 0);
      const ry = parseFloat(el.getAttribute("ry") || 0);
      if (!(rx > 0) || !(ry > 0)) return "";
      return `M${cx - rx},${cy}a${rx},${ry} 0 1 0 ${rx * 2},0a${rx},${ry} 0 1 0 ${-rx * 2},0z`;
    }
    return "";
  }

  function hrefId(el) {
    const raw = el.getAttribute("href") || el.getAttributeNS("http://www.w3.org/1999/xlink", "href") || "";
    const hash = raw.split("#")[1];
    return hash ? decodeURIComponent(hash) : "";
  }

  function expandUses(svg) {
    let guard = 0;
    while (guard < 40) {
      guard += 1;
      const uses = [...svg.querySelectorAll("use")];
      if (!uses.length) break;
      for (const use of uses) {
        const id = hrefId(use);
        const doc = svg.ownerDocument || svg;
        const ref = id ? doc.getElementById(id) : null;
        const g = document.createElementNS(NS, "g");
        const x = parseFloat(use.getAttribute("x") || 0) || 0;
        const y = parseFloat(use.getAttribute("y") || 0) || 0;
        const tr = use.getAttribute("transform") || "";
        g.setAttribute("transform", `${tr} translate(${x},${y})`.trim());
        if (ref && ref !== use && !use.contains(ref)) {
          const name = ref.localName;
          if (name === "symbol" || name === "svg" || name === "g") {
            for (const ch of [...ref.childNodes]) g.appendChild(ch.cloneNode(true));
          } else {
            g.appendChild(ref.cloneNode(true));
          }
        }
        use.replaceWith(g);
      }
    }
  }

  function stripSvgNoise(text) {
    return String(text || "")
      .replace(/^\uFEFF/, "")
      .replace(/<!DOCTYPE[\s\S]*?(\[[\s\S]*?\])?\s*>/i, "");
  }

  function svgCanvasMm(root) {
    const vb = (root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    const hasVb = vb.length === 4 && vb.every((n) => Number.isFinite(n));
    const vw = hasVb ? vb[2] : parseLenMm(root.getAttribute("width"), 100, 1);
    const vh = hasVb ? vb[3] : parseLenMm(root.getAttribute("height"), 100, 1);
    const fallbackW = hasVb ? vb[2] * PX_MM : 100;
    const fallbackH = hasVb ? vb[3] * PX_MM : fallbackW;
    const widthMm = parseLenMm(root.getAttribute("width"), fallbackW, fallbackW);
    const uu = widthMm / Math.max(vw, 1e-9);
    const heightMm = parseLenMm(root.getAttribute("height"), hasVb ? vh * uu : fallbackH, fallbackH);
    return {
      ox: hasVb ? vb[0] : 0,
      oy: hasVb ? vb[1] : 0,
      vw: Math.max(vw, 1e-9),
      vh: Math.max(vh, 1e-9),
      widthMm,
      heightMm,
      uuX: widthMm / Math.max(vw, 1e-9),
      uuY: heightMm / Math.max(vh, 1e-9),
    };
  }

  function hiddenStyle(el) {
    const attr = `${el.getAttribute("display") || ""} ${el.getAttribute("visibility") || ""}`.toLowerCase();
    if (/\bnone\b/.test(attr) || /\bhidden\b/.test(attr)) return true;
    const style = el.getAttribute("style") || "";
    if (/display\s*:\s*none/i.test(style) || /visibility\s*:\s*hidden/i.test(style)) return true;
    return false;
  }

  function collectSvgShapes(root) {
    const els = [];
    let text = 0;
    let images = 0;
    const walk = (el) => {
      if (!el || el.nodeType !== 1) return;
      const name = el.localName;
      if (SKIP_SVG.test(name)) return;
      if (hiddenStyle(el)) return;
      if (name === "text" || name === "tspan" || name === "textPath") {
        text += 1;
        return;
      }
      if (name === "image") {
        images += 1;
        return;
      }
      if (SHAPE_SVG.test(name)) els.push(el);
      for (const child of el.children) walk(child);
    };
    walk(root);
    return { els, text, images };
  }

  function rotateMm(x, y, w, h, deg) {
    const r = ((deg % 360) + 360) % 360;
    if (r === 90) return { x: h - y, y: x };
    if (r === 180) return { x: w - x, y: h - y };
    if (r === 270) return { x: y, y: w - x };
    return { x, y };
  }

  function svgScorePaths(text, inner, p) {
    p = p || {};
    const cleaned = stripSvgNoise(text);
    const doc = new DOMParser().parseFromString(cleaned, "image/svg+xml");
    const root = doc.documentElement;
    if (root && /parsererror/i.test(root.localName)) throw new Error("SVG parse failed.");
    if (!root || root.localName !== "svg") throw new Error("Not an SVG file.");
    expandUses(root);
    const canvas = svgCanvasMm(root);
    const found = collectSvgShapes(root);
    const stepUser = 0.15 / Math.max(Math.min(canvas.uuX, canvas.uuY), 1e-9);
    const raw = [];
    for (const el of found.els) {
      const d = shapeToD(el);
      if (!d) continue;
      const aff = accumulatedTransform(el, root);
      const pts = samplePath(d, aff, stepUser);
      if (pts.length < 2) continue;
      const mm = pts.map(([x, y]) => [(x - canvas.ox) * canvas.uuX, (y - canvas.oy) * canvas.uuY]);
      raw.push({ pts: mm, closed: /z\s*$/i.test(d.trim()) });
    }
    if (!raw.length) {
      let reason = "No vector strokes in this SVG.";
      if (found.images && !found.els.length) reason = "This SVG is a bitmap wrapper — use Photo as tone, or trace it to paths first.";
      else if (found.text && !found.els.length) reason = "This SVG is text-only. Convert text to paths in Inkscape first.";
      return { paths: [], polylines: [], reason };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const g of raw) {
      for (const [x, y] of g.pts) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
    const bw = Math.max(maxX - minX, 1e-6);
    const bh = Math.max(maxY - minY, 1e-6);
    const r = ((p.rotate || 0) % 360 + 360) % 360;
    const swap = r === 90 || r === 270;
    const W = swap ? bh : bw;
    const H = swap ? bw : bh;
    const pl = placeImage(W, H, inner, p.place, p.tilt, p.crop);
    const cx = inner.x + inner.w * 0.5;
    const cy = inner.y + inner.h * 0.5;
    // Crop offset is in screen space, so it is pre-mirrored to survive the flip below.
    const ccx = cx + (p.flipH ? -(pl.cx - cx) : pl.cx - cx);
    const ccy = cy + (p.flipV ? -(pl.cy - cy) : pl.cy - cy);
    const ca = Math.cos(pl.angle);
    const sa = Math.sin(pl.angle);
    const paths = [];
    const polylines = [];
    for (const g of raw) {
      const pts = g.pts.map(([x, y]) => {
        const rot = rotateMm(x - minX, y - minY, bw, bh, r);
        const u = (rot.x - W * 0.5) * pl.sx;
        const v = (rot.y - H * 0.5) * pl.sy;
        let px = ccx + u * ca - v * sa;
        let py = ccy + u * sa + v * ca;
        if (p.flipH) px = 2 * cx - px;
        if (p.flipV) py = 2 * cy - py;
        return [px, py];
      });
      const clipped = clipPolyline(pts, inner, g.closed);
      for (const pl of clipped) {
        const pd = pathFromPts(pl.pts);
        if (pd) {
          paths.push(`<path d="${pd}" ${stroke(SCORE, hairWidth(p))}/>`);
          polylines.push(pl);
        }
      }
    }
    return { paths, polylines, placement: pl, reason: "" };
  }

  /**
   * Generated strokes drawn in a W0×H0 mm window (the frame before Rotate) placed into `inner`
   * with the frame's rotate, tilt, mirror and crop, then clipped to it. Colours are kept.
   */
  function placeStrokes(raw, W0, H0, inner, p) {
    p = p || {};
    const r = ((p.rotate || 0) % 360 + 360) % 360;
    const swap = r === 90 || r === 270;
    const W = swap ? H0 : W0;
    const H = swap ? W0 : H0;
    const pl = placeImage(W, H, inner, p.place, p.tilt, p.crop);
    const cx = inner.x + inner.w * 0.5;
    const cy = inner.y + inner.h * 0.5;
    const ccx = cx + (p.flipH ? -(pl.cx - cx) : pl.cx - cx);
    const ccy = cy + (p.flipV ? -(pl.cy - cy) : pl.cy - cy);
    const ca = Math.cos(pl.angle);
    const sa = Math.sin(pl.angle);
    const out = [];
    for (const g of raw || []) {
      const pts = g.pts.map(([x, y]) => {
        const rot = rotateMm(x, y, W0, H0, r);
        const u = (rot.x - W * 0.5) * pl.sx;
        const v = (rot.y - H * 0.5) * pl.sy;
        let px = ccx + u * ca - v * sa;
        let py = ccy + u * sa + v * ca;
        if (p.flipH) px = 2 * cx - px;
        if (p.flipV) py = 2 * cy - py;
        return [px, py];
      });
      for (const c of clipPolyline(pts, inner, g.closed)) out.push({ pts: c.pts, closed: c.closed, color: g.color, layer: g.layer });
    }
    return out;
  }

  global.Laser = {
    SCORE,
    CUT,
    GUIDE,
    HOLDER,
    defaults,
    packGrid,
    cellOrigin,
    cellAt,
    sheetFit,
    SHEET_SPACE,
    sheetSize,
    cellParams,
    frameInCell,
    holderInCell,
    fitMatrix,
    placeImage,
    toneLut,
    edgeStrength,
    polylineLen,
    applyFlipRotate,
    gridCuts,
    vectorLayers,
    dxfFromCutsAndLines,
    calibrationJob,
    testMatrixJob,
    grayAt,
    ditherGray,
    hatchLines,
    traceLineArt,
    polylinesToScore,
    packBmp1Bit,
    bitsToImageData,
    imageDataPngHref,
    svgScorePaths,
    placeStrokes,
    parseLenMm,
    fmt,
    hairWidth,
  };
})(window);
