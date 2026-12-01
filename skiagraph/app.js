(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const form = $("controls");
  const fileInput = $("file");
  const replaceInput = $("replaceFile");
  const statusEl = $("status");
  const sheetInfo = $("sheetInfo");
  const sheetHint = $("sheetHint");
  const preview = $("preview");
  const previewHairEl = $("previewHairMm");
  const viewport = $("viewport");
  const zoomPct = $("zoomPct");
  const clipsEl = $("clips");
  const tray = $("tray");
  const trayBody = $("trayBody");
  const dropLabel = $("dropLabel");
  const selCount = $("selCount");
  const scopeName = $("scopeName");
  const scopeSub = $("scopeSub");
  const headThumb = $("headThumb");
  const cropZoomEl = $("cropZoom");
  const cropResetEl = $("cropReset");
  const histEl = $("hist");
  const statsLine = $("statsLine");
  const statsChart = $("statsChart");
  const statsTitle = $("statsTitle");
  const burnTotalEl = $("burnTotal");
  const toast = $("toast");
  const toastMsg = $("toastMsg");
  const undoBtn = $("undo");
  const loupe = $("loupe");
  const loupeLabel = $("loupeLabel");
  const splitPos = $("splitPos");
  const setPicker = $("setPicker");
  const setDepthEl = $("setDepth");
  const setDepthOut = $("setDepthOut");
  const setCountEl = $("setCount");

  let timer = 0;
  let soonTimer = 0;
  let rebuildBusy = false;
  let rebuildAgain = false;
  /** Frames in tray order. Each owns a full `look`. */
  let slots = [];
  let selected = new Set();
  let anchorId = null;
  let lastJob = null;
  let lastBmp = null;
  let lastScore = [];
  let lastParams = null;
  let lastCells = [];
  let previewKind = "job";
  let sheetMm = { w: 54, h: 54 };
  let zoom = 1;
  let pan = null;
  let cropDrag = null;
  let gripDrag = null;
  let lastLayers = [];
  let applying = false;
  let nextId = 1;
  let viewMode = "result";
  let hoverKey = null;
  let ghostId = null;
  let ghostTimer = 0;
  let clipboardLook = null;
  const ZMIN = 0.05;
  const ZMAX = 16;
  const BASE = 16;
  const MAX_COPIES = 99;
  const CACHE_PER_SLOT = 16;
  const MODES = ["trace", "hatch", "dither"];
  const MODE_NAME = { trace: "Line", hatch: "Fill", dither: "Image", gen: "Generate" };
  const CUT_LOOP_MM = 4 * 49.8 - (8 - 2 * Math.PI) * 4.166;
  /** Sets mode (index.html#sets): each frame is a row of slides (SET_N unless set per image) zooming into one point, rows SET_ROW_GAP mm apart. */
  const SETS = location.hash === "#sets";
  const SET_N = 10;
  /** Most slides one image can have; the tally mark wraps onto a second line past 30. */
  const SET_N_MAX = 60;
  const CAROUSEL = 80;
  const SET_ROW_GAP = 4;
  const SET_DEPTH = 10;
  const SET_DEPTH_MAX = 40;

  const store = {
    get(k, fallback) {
      try {
        const v = localStorage.getItem(k);
        return v == null ? fallback : JSON.parse(v);
      } catch {
        return fallback;
      }
    },
    set(k, v) {
      try {
        if (v == null) localStorage.removeItem(k);
        else localStorage.setItem(k, JSON.stringify(v));
      } catch {
        /* storage blocked */
      }
    },
  };

  /** Generate: colour layers shared by every generated frame (gen/core.js), kept between visits. */
  let genLayers = loadGenLayers();
  function loadGenLayers() {
    const saved = store.get("aadisc.genLayers", null);
    const base = Gen.defaultLayers();
    if (!saved || !Array.isArray(saved.list) || !saved.roles) return base;
    const byId = new Map(saved.list.map((l) => [l.id, l]));
    return {
      list: base.list.map((l) => (l.fixed ? l : { ...l, ...(byId.get(l.id) || {}) })),
      roles: { ...base.roles, ...saved.roles },
    };
  }

  // ---------------------------------------------------------------- sliders

  function bindLogSlider(rangeEl, numEl, min, max) {
    const posMax = 1000;
    const zeroOk = min <= 0;
    const logMin = zeroOk ? 0.05 : min;
    const z = zeroOk ? 0.04 : 0;
    const fmt = (v) => (v <= 0 ? "0" : v >= 10 ? v.toFixed(1) : v.toFixed(2));
    const fromPos = (p) => {
      const t = Math.min(1, Math.max(0, Number(p) / posMax));
      if (zeroOk && t <= z) return (t / z) * logMin;
      const u = (t - z) / Math.max(1e-9, 1 - z);
      return logMin * Math.pow(max / logMin, u);
    };
    const toPos = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) return 0;
      if (zeroOk && n <= 0) return 0;
      const c = Math.min(max, Math.max(logMin, n));
      const u = Math.log(c / logMin) / Math.log(max / logMin);
      return Math.round((z + u * (1 - z)) * posMax);
    };
    rangeEl.addEventListener("input", () => {
      numEl.value = fmt(fromPos(rangeEl.value));
      numEl.placeholder = "";
      rangeEl.setAttribute("aria-valuetext", numEl.value);
    });
    numEl.addEventListener("input", () => {
      const n = Number(numEl.value);
      if (numEl.value !== "" && Number.isFinite(n) && n >= 0) rangeEl.value = String(toPos(n));
      rangeEl.setAttribute("aria-valuetext", numEl.value);
    });
    rangeEl.value = String(toPos(numEl.value));
    rangeEl.setAttribute("aria-valuetext", numEl.value);
    return {
      set(v) {
        const n = Number(v);
        numEl.value = Number.isFinite(n) ? fmt(n) : numEl.value;
        rangeEl.value = String(toPos(n));
        rangeEl.setAttribute("aria-valuetext", numEl.value);
      },
    };
  }

  /** Linear slider + number box pair. */
  function bindLinSlider(rangeEl, numEl, lo, hi) {
    rangeEl.addEventListener("input", () => {
      numEl.value = rangeEl.value;
      numEl.placeholder = "";
      rangeEl.setAttribute("aria-valuetext", rangeEl.value);
    });
    numEl.addEventListener("input", () => {
      const n = Number(numEl.value);
      if (numEl.value !== "" && Number.isFinite(n)) rangeEl.value = String(Math.min(hi, Math.max(lo, n)));
      rangeEl.setAttribute("aria-valuetext", numEl.value);
    });
    return {
      set(v) {
        const n = Number(v);
        const s = Number.isFinite(n) ? String(Math.round(Math.min(hi, Math.max(lo, n)) * 100) / 100) : String(lo);
        rangeEl.value = s;
        numEl.value = s;
        rangeEl.setAttribute("aria-valuetext", s);
      },
    };
  }

  const contrastCtl = bindLogSlider($("contrast"), $("contrastN"), 0, 20);
  const detailCtl = bindLogSlider($("edgeDetail"), $("edgeDetailN"), 0.2, 100);
  const minLineCtl = bindLogSlider($("minLineMm"), $("minLineMmN"), 0, 8);
  const smoothCtl = bindLinSlider($("lineSmooth"), $("lineSmoothN"), 0, 20);
  const brightCtl = bindLinSlider($("brightnessR"), $("brightness"), -1, 1);

  // ---------------------------------------------------------------- fields

  /** Settings every frame owns. */
  const IMAGE_FIELDS = {
    art: { t: "radio", name: "art" },
    place: { t: "radio", name: "place" },
    dither: { t: "radio", name: "dither" },
    edgeDetail: { t: "slider", num: "edgeDetailN", range: "edgeDetail", set: (v) => detailCtl.set(v) },
    lineLengthMm: { t: "slider", num: "minLineMmN", range: "minLineMm", set: (v) => minLineCtl.set(v) },
    lineSmooth: { t: "slider", num: "lineSmoothN", range: "lineSmooth", set: (v) => smoothCtl.set(v) },
    contrast: { t: "slider", num: "contrastN", range: "contrast", set: (v) => contrastCtl.set(v) },
    brightness: { t: "slider", num: "brightness", range: "brightnessR", set: (v) => brightCtl.set(v) },
    invert: { t: "check", id: "invert" },
    gamma: { t: "num", id: "gamma" },
    black: { t: "num", id: "levelBlack" },
    white: { t: "num", id: "levelWhite" },
    traceRes: { t: "select", id: "traceRes" },
    traceBlur: { t: "select", id: "traceBlur", int: true },
    traceSimplify: { t: "num", id: "traceSimplify" },
    traceMinMm: { t: "num", id: "traceMinMm" },
    hatchMm: { t: "num", id: "hatchMm" },
    mmPerDot: { t: "num", id: "mmPerDot" },
    rotate: { t: "select", id: "rotate", int: true },
    tilt: { t: "num", id: "tilt" },
    flipH: { t: "check", id: "flipH" },
    flipV: { t: "check", id: "flipV" },
    padding: { t: "num", id: "padding" },
  };
  /** Settings for the whole job. */
  const SHEET_FIELDS = {
    showGuides: { t: "check", id: "showGuides" },
    guidesInFile: { t: "check", id: "guidesInFile" },
    orientMark: { t: "check", id: "orientMark" },
    scoreOnly: { t: "check", id: "scoreOnly" },
    hairMm: { t: "num", id: "hairMm" },
    speedScore: { t: "num", id: "speedScore" },
    speedCut: { t: "num", id: "speedCut" },
    speedEngrave: { t: "num", id: "speedEngrave" },
    speedTravel: { t: "num", id: "speedTravel" },
  };
  const ALL_FIELDS = { ...IMAGE_FIELDS, ...SHEET_FIELDS };
  const IMAGE_KEYS = Object.keys(IMAGE_FIELDS);
  const SPEED_KEYS = ["speedScore", "speedCut", "speedEngrave", "speedTravel"];
  const KEY_BY_ID = {};
  const KEY_BY_NAME = {};
  for (const [k, f] of Object.entries(ALL_FIELDS)) {
    if (f.t === "radio") KEY_BY_NAME[f.name] = k;
    else if (f.t === "slider") {
      KEY_BY_ID[f.num] = k;
      KEY_BY_ID[f.range] = k;
    } else KEY_BY_ID[f.id] = k;
  }

  const PLACE_KEYS = ["place", "rotate", "tilt", "flipH", "flipV"];
  const TONE_KEYS = ["contrast", "invert", "brightness", "gamma", "black", "white"];
  const TRACE_KEYS = ["edgeDetail", "lineSmooth", "lineLengthMm", "traceBlur", "traceSimplify", "traceMinMm"];
  const pick = (o, keys) => keys.map((k) => o[k]);

  function keyForTarget(t) {
    if (!t) return null;
    if (t.type === "radio") return KEY_BY_NAME[t.name] || null;
    return KEY_BY_ID[t.id] || null;
  }

  function readField(key) {
    const f = ALL_FIELDS[key];
    if (f.t === "radio") return form.querySelector(`input[name="${f.name}"]:checked`)?.value;
    if (f.t === "check") return $(f.id).checked;
    const el = $(f.t === "slider" ? f.num : f.id);
    if (el.value === "") return undefined;
    if (f.t === "select") return f.int ? parseInt(el.value, 10) : el.value;
    const n = Number(el.value);
    return Number.isFinite(n) ? n : undefined;
  }

  function writeField(key, v, mixed) {
    const f = ALL_FIELDS[key];
    if (f.t === "radio") {
      form.querySelectorAll(`input[name="${f.name}"]`).forEach((r) => {
        r.checked = !mixed && r.value === String(v);
      });
      return;
    }
    if (f.t === "check") {
      const el = $(f.id);
      el.indeterminate = !!mixed;
      el.checked = !mixed && !!v;
      return;
    }
    if (f.t === "slider") {
      const num = $(f.num);
      if (mixed) {
        num.value = "";
        num.placeholder = "—";
        const r = $(f.range);
        r.value = String((Number(r.max) + Number(r.min)) / 2);
        r.setAttribute("aria-valuetext", "mixed");
      } else {
        num.placeholder = "";
        f.set(v);
      }
      return;
    }
    if (f.t === "select") {
      const el = $(f.id);
      let mo = el.querySelector("option[data-mixed]");
      if (mixed) {
        if (!mo) {
          mo = new Option("Mixed", "");
          mo.dataset.mixed = "1";
          el.add(mo, 0);
        }
        el.value = "";
      } else {
        if (mo) mo.remove();
        el.value = String(v);
      }
      return;
    }
    const el = $(f.id);
    if (mixed) {
      el.value = "";
      el.placeholder = "—";
    } else {
      el.placeholder = "";
      el.value = String(v);
    }
  }

  /** Factory settings = what the page ships with. */
  const FACTORY = {};
  for (const k of IMAGE_KEYS) FACTORY[k] = readField(k);
  const sheetOpts = {};
  for (const k of Object.keys(SHEET_FIELDS)) sheetOpts[k] = readField(k);
  Object.assign(sheetOpts, store.get("aadisc.speeds", {}));
  for (const k of SPEED_KEYS) writeField(k, sheetOpts[k], false);

  /** Acrylic piece the holders are packed onto. Empty width/height = no limit (one free grid). */
  const ACRYLIC_IDS = { sheetW: "sheetW", sheetH: "sheetH", margin: "sheetMargin", sheets: "sheetCount", fitSets: "fitSets" };
  const acrylic = Object.assign({ sheetW: 280, sheetH: 150, margin: 2, sheets: 1, fitSets: true }, store.get("aadisc.acrylic", {}));
  for (const [k, id] of Object.entries(ACRYLIC_IDS)) {
    if (k === "fitSets") $(id).checked = !!acrylic.fitSets;
    else $(id).value = acrylic[k] > 0 || k === "margin" ? String(acrylic[k]) : "";
  }

  function readAcrylic() {
    const num = (id) => {
      const v = $(id).value.trim();
      const n = Number(v);
      return v === "" || !Number.isFinite(n) || n < 0 ? 0 : n;
    };
    acrylic.sheetW = num("sheetW");
    acrylic.sheetH = num("sheetH");
    const m = $("sheetMargin").value.trim();
    acrylic.margin = m === "" || !Number.isFinite(Number(m)) ? 2 : Math.max(0, Number(m));
    acrylic.sheets = Math.max(1, Math.round(num("sheetCount")) || 1);
    acrylic.fitSets = $("fitSets").checked;
    store.set("aadisc.acrylic", { ...acrylic });
  }

  let savedDefault = store.get("aadisc.default", null);
  let lastLook = null;
  /** Settings shown while the tray is empty; they seed the next import. */
  let pendingLook = null;

  function templateLook() {
    return { ...FACTORY, ...(pendingLook || savedDefault || lastLook || {}) };
  }

  // ---------------------------------------------------------------- frames

  const totalRotate = (s, look) => ((((look || s.look).rotate || 0) + (s.autoRotate || 0)) % 360 + 360) % 360;
  const slotById = (id) => slots.find((s) => s.id === id) || null;
  const indexOfId = (id) => slots.findIndex((s) => s.id === id);
  const selectedSlots = () => slots.filter((s) => selected.has(s.id));
  const firstSelected = () => selectedSlots()[0] || null;
  /** A drag on one selected frame in the preview moves every selected frame the same way. */
  const shareWithSelected = (src, fn) => {
    if (selected.has(src.id)) for (const t of selectedSlots()) if (t !== src) fn(t);
  };
  const names = (list) => (list.length === 1 ? list[0].name : `${list.length} frames`);

  /** Generate frame in sheet cell i: which slide of its run it is (k) and how many it has (n). */
  function genCell(i, slot) {
    if (SETS) return { k: setCell(i).k, n: setN(slot) };
    const m = Math.max(1, slots.length);
    return { k: Math.floor(i / m), n: Math.max(1, slideCount(i % m)) };
  }

  /** The window a Generate frame draws into, before Rotate turns it (portrait when turned 90°). */
  function genWindow(slot, look) {
    const pad = Math.max(0, Number((look || slot.look).padding) || 0);
    const w = Math.max(0.1, Laser.HOLDER.apertureW - 2 * pad);
    const h = Math.max(0.1, Laser.HOLDER.apertureH - 2 * pad);
    const r = totalRotate(slot, look);
    return r === 90 || r === 270 ? { w: h, h: w } : { w, h };
  }

  /** Carousel slot (1-based) of slide k of a frame. */
  function genCarousel(slot, k) {
    const si = indexOfId(slot.id);
    if (si < 0) return k + 1;
    if (SETS) return setStarts()[si] + k + 1;
    return si + k * slots.length + 1;
  }

  /** Tray and header thumbnail of a Generate frame: its first slide. */
  function genThumb(slot) {
    const win = genWindow(slot);
    const si = indexOfId(slot.id);
    const n = si < 0 ? 1 : Math.max(1, slideCount(si));
    const strokes = Gen.render(slot.gen, 0, n, win.w, win.h, genLayers, genCarousel(slot, 0));
    const text = Gen.toSvg(strokes, win.w, win.h, { px: 240, stroke: 0.16, bg: "#efece6" });
    // A data URL, so tray images still holding the previous thumbnail never point at a revoked blob.
    slot.thumbUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    const img = new Image();
    img.onload = () => {
      if (selected.has(slot.id)) drawHeadThumb(slotById(slot.id));
      if (SETS) drawSetPicker();
    };
    img.src = slot.thumbUrl;
    slot.svgImg = img;
  }

  let genThumbTimer = 0;
  function genThumbSoon(slot) {
    window.clearTimeout(genThumbTimer);
    genThumbTimer = window.setTimeout(() => {
      genThumb(slot);
      refreshClips();
    }, 200);
  }

  function makeGenSlot(spec, name, look) {
    const s = {
      id: nextId++,
      name,
      file: null,
      bytes: 0,
      look: { ...(look || templateLook()) },
      crop: { x: 0, y: 0, z: 1 },
      // Sequencing does the work across a set, so generated frames start without the zoom.
      set: { depth: 1, x: 0, y: 0 },
      ver: 1,
      cache: new Map(),
      thumbCanvas: null,
      thumbKey: "",
      sec: 0,
      kind: "gen",
      gen: spec,
      autoRotate: 0,
      thumbUrl: null,
      svgImg: null,
    };
    genThumb(s);
    return s;
  }

  /** Add `count` Generate frames from a preset, each with its own seed. */
  function addGenFrames(presetId, count) {
    const preset = Gen.PRESETS.find((q) => q.id === presetId) || Gen.PRESETS[0];
    const prevCount = slots.length;
    const prevCopies = copiesValue();
    const wasEmpty = prevCount === 0;
    const made = [];
    for (let i = 0; i < Math.max(1, count); i += 1) {
      const spec = preset.make();
      made.push(makeGenSlot(spec, `${preset.name}${count > 1 ? ` ${i + 1}` : ""}`));
    }
    slots = slots.concat(made);
    if (wasEmpty) pendingLook = null;
    selected = new Set([made[0].id]);
    anchorId = made[0].id;
    followCount(prevCount, prevCopies, wasEmpty);
    renderClips();
    for (const s of made) genThumb(s);
    syncInspector();
    rebuild();
    showTab("slide");
    statusEl.textContent = `Added ${made.length} Generate frame${made.length === 1 ? "" : "s"}: ${preset.name}.`;
  }

  /** The frame drawn in sheet cell i: in Sets each frame fills setN(frame) cells in carousel order. */
  function slotAt(i) {
    if (!slots.length) return null;
    return SETS ? slots[setCell(i).r] || null : slots[i % slots.length];
  }

  /**
   * Sets with "Equal sets fill the sheets": the one set length every image gets, the most that
   * fit on the sheets and in the 80-slot carousel. null when off or no sheet size is set.
   */
  function autoSetN() {
    if (!SETS || !acrylic.fitSets || !slots.length) return null;
    const fit = Laser.sheetFit({ ...Laser.defaults(), gap: 0, margin: acrylic.margin, sheetW: acrylic.sheetW, sheetH: acrylic.sheetH });
    if (!fit) return null;
    const room = Math.min(fit.per * acrylic.sheets, CAROUSEL);
    return Math.max(1, Math.min(SET_N_MAX, Math.floor(room / slots.length)));
  }

  /** Sets: number of slides in this image's zoom set (default SET_N). */
  function setN(slot) {
    const auto = autoSetN();
    if (auto) return auto;
    const n = slot && slot.set ? Number(slot.set.n) : NaN;
    return Number.isFinite(n) && n >= 1 ? Math.min(SET_N_MAX, Math.round(n)) : SET_N;
  }

  /** Sets: carousel index of each image's first slide, plus the total at the end. */
  function setStarts() {
    const st = [0];
    for (const s of slots) st.push(st[st.length - 1] + setN(s));
    return st;
  }

  /** Sets: sheet cell i → image r and slide k (0-based) within its set. */
  function setCell(i) {
    const st = setStarts();
    for (let r = 0; r < slots.length; r += 1) if (i < st[r + 1]) return { r, k: i - st[r] };
    return { r: slots.length, k: 0 };
  }

  /** Sets: zoom of slide k (0…n−1) runs 1 → depth with an equal ratio per step. */
  function setZoomAt(slot, k) {
    const n = setN(slot);
    return n < 2 ? 1 : Math.pow(Math.max(1, slot.set.depth), k / (n - 1));
  }

  /**
   * Sets: tally mark for slide number n (1…set length), scored just under the bottom-left of the guide frame.
   * Groups of five: four strokes and a diagonal through them; past six groups it wraps to a second line.
   */
  const TALLY = { h: 1.8, step: 0.5, groupGap: 1.1, below: 0.6 };
  function tallyLines(frame, n) {
    const lines = [];
    let x = frame.x;
    let top = frame.y + frame.h + TALLY.below;
    let bot = top + TALLY.h;
    for (let g = 0; g < Math.ceil(n / 5); g += 1) {
      if (g && g % 6 === 0) {
        x = frame.x;
        top = bot + TALLY.below;
        bot = top + TALLY.h;
      }
      const inGroup = Math.min(5, n - g * 5);
      const x0 = x;
      for (let j = 0; j < Math.min(4, inGroup); j += 1) {
        lines.push({ pts: [[x, top], [x, bot]], closed: false });
        x += TALLY.step;
      }
      if (inGroup === 5) {
        lines.push({ pts: [[x0 - 0.25, bot - 0.3], [x0 + 3 * TALLY.step + 0.25, top + 0.3]], closed: false });
      }
      x = x0 + 4 * TALLY.step + TALLY.groupGap;
    }
    return lines;
  }

  /** Sets: window-space crop that keeps the zoom point fixed on screen while zooming about it. */
  function setCrop(slot, k) {
    const z = setZoomAt(slot, k);
    return { x: slot.set.x * (1 - z), y: slot.set.y * (1 - z), z };
  }

  function copiesEl() {
    return $("slides");
  }

  function copiesValue() {
    if (SETS) return slots.length ? setStarts()[slots.length] : SET_N;
    return Math.max(1, Math.min(MAX_COPIES, parseInt(copiesEl().value, 10) || 1));
  }

  /** One copy per frame, unless the copy count was set by hand. */
  function followCount(prevCount, prevCopies, force) {
    if (SETS) return;
    if (!(force || prevCopies === prevCount)) return;
    const n = Math.max(1, Math.min(MAX_COPIES, slots.length));
    copiesEl().value = String(n);
    $("columns").value = String(columnsForViewport(n));
  }

  /** There is always a selected frame while the tray has any. */
  function ensureSelection() {
    for (const id of [...selected]) if (!slotById(id)) selected.delete(id);
    if (!selected.size && slots.length) {
      const keep = anchorId != null && slotById(anchorId) ? anchorId : slots[0].id;
      selected.add(keep);
      anchorId = keep;
    }
    if (!slots.length) selected.clear();
  }

  function sheetParams() {
    const p = Laser.defaults();
    Object.assign(p, FACTORY, sheetOpts);
    p.slides = copiesValue();
    p.columns = Math.max(1, Math.min(MAX_COPIES, parseInt($("columns").value, 10) || 1));
    if (SETS) {
      p.columns = SET_N;
      p.gap = 0;
      p.rowGap = SET_ROW_GAP;
    }
    p.margin = acrylic.margin;
    p.sheetW = acrylic.sheetW;
    p.sheetH = acrylic.sheetH;
    // On an acrylic sheet holders pack edge to edge in carousel order, so Sets rows share sheets.
    if (Laser.sheetFit(p)) p.rowGap = p.gap;
    else if (SETS && slots.length) {
      // Without a sheet each image keeps its own row, as long as its set.
      const st = setStarts();
      p.columns = Math.max(...slots.map(setN));
      p.cellXY = [];
      slots.forEach((s, r) => {
        for (let k = 0; k < setN(s); k += 1) p.cellXY[st[r] + k] = Laser.cellOrigin(k, p.columns, p.cell, p.gap, p.margin, p.rowGap);
        for (let k = 0; k < setN(s); k += 1) p.cellXY[st[r] + k].y += r * (p.cell + p.rowGap);
      });
    }
    p.cellLooks = Array.from({ length: p.slides }, (_, i) => cellLook(i, p));
    return p;
  }

  function cellLook(i, p) {
    const slot = slotAt(i);
    if (!slot) return p;
    const look = Object.assign({}, p, slot.look);
    look.rotate = totalRotate(slot, look);
    look.crop = SETS ? setCrop(slot, setCell(i).k) : slot.crop;
    return look;
  }

  // ---------------------------------------------------------------- tabs and inspector

  const TABS = ["slide", "sheet", "job"];

  function showTab(name) {
    for (const id of TABS) {
      const on = id === name;
      $(`panel-${id}`).hidden = !on;
      const tab = $(`tab-${id}`);
      tab.setAttribute("aria-selected", on ? "true" : "false");
      tab.tabIndex = on ? 0 : -1;
    }
  }

  function syncInspector() {
    applying = true;
    ensureSelection();
    const sel = selectedSlots();
    const looks = sel.length ? sel.map((s) => s.look) : [templateLook()];
    for (const key of IMAGE_KEYS) {
      const vals = looks.map((l) => l[key]);
      writeField(key, vals[0], vals.some((v) => v !== vals[0]));
    }
    for (const key of Object.keys(SHEET_FIELDS)) writeField(key, sheetOpts[key], false);
    document.body.classList.toggle("sel-svg", sel.length > 0 && sel.every((s) => s.kind === "svg" || s.kind === "gen"));
    document.body.classList.toggle("sel-gen", sel.some((s) => s.kind === "gen"));
    GenUI.refresh();

    cropZoomEl.disabled = !sel.length;
    cropResetEl.disabled = !sel.length;
    const zs = sel.map((s) => Math.round((SETS ? s.set.depth : s.crop.z || 1) * 100));
    if (zs.length && zs.every((z) => z === zs[0])) {
      cropZoomEl.value = String(zs[0]);
      cropZoomEl.placeholder = "";
    } else {
      cropZoomEl.value = "";
      cropZoomEl.placeholder = "—";
    }
    $("applyAll").disabled = !sel.length || slots.length < 2;
    $("copyLook").disabled = !sel.length;
    $("pasteLook").disabled = !sel.length || !clipboardLook;
    updateScope();
    drawHist();
    drawStats();
    drawSetPicker();
    applying = false;
  }

  function updateScope() {
    document.body.classList.toggle("is-empty", slots.length === 0);
    const sel = selectedSlots();
    if (!sel.length) {
      scopeName.textContent = "New frames";
      scopeSub.textContent = savedDefault ? "Your saved default. Edits here apply to the next import." : "Edits here apply to the next import.";
    } else if (sel.length === 1) {
      const s = sel[0];
      const nums = slideLabels(indexOfId(s.id));
      scopeName.textContent = nums ? `${s.name} · ${nums}` : s.name;
      scopeSub.textContent =
        s.kind === "svg"
          ? "SVG strokes. Place and frame settings apply."
          : s.kind === "gen"
            ? `Generate · seed ${s.gen.seed} · ${Gen.SEQ_MODES.find((m) => m[0] === s.gen.seq.mode)?.[1] || ""}`
            : `${MODE_NAME[s.look.art]} · ${s.pxW}×${s.pxH} px`;
    } else {
      scopeName.textContent = `${sel.length} frames`;
      scopeSub.textContent = "Edits apply to all of them. Fields marked — differ.";
    }
    drawHeadThumb(sel[0] || null);
    const n = slots.length;
    dropLabel.textContent = n ? `${n} file${n === 1 ? "" : "s"}` : "No frames";
    selCount.textContent = n ? ` · ${sel.length} selected` : "";
    $("selectAll").disabled = n < 2 || sel.length === n;
  }

  function drawHeadThumb(slot) {
    const g = headThumb.getContext("2d");
    g.clearRect(0, 0, headThumb.width, headThumb.height);
    if (!slot) {
      headThumb.hidden = true;
      return;
    }
    headThumb.hidden = false;
    if (slot.kind === "image") {
      updateThumb(slot);
      g.drawImage(slot.thumbCanvas, 0, 0, headThumb.width, headThumb.height);
    } else {
      g.fillStyle = "#efece6";
      g.fillRect(0, 0, headThumb.width, headThumb.height);
      if (slot.svgImg && slot.svgImg.complete && slot.svgImg.naturalWidth) {
        const k = Math.min(headThumb.width / slot.svgImg.naturalWidth, headThumb.height / slot.svgImg.naturalHeight);
        const w = slot.svgImg.naturalWidth * k;
        const h = slot.svgImg.naturalHeight * k;
        g.drawImage(slot.svgImg, (headThumb.width - w) / 2, (headThumb.height - h) / 2, w, h);
      }
    }
  }

  /** What fits on the acrylic piece, and whether a smaller margin would fit another row or column. */
  function acrylicHint(p, n) {
    const fit = Laser.sheetFit(p);
    if (!fit) return "No sheet size: one grid as wide as Columns.";
    if (!fit.per) return `${fit.w}×${fit.h} mm is smaller than one ${p.cell} mm holder. Nothing fits.`;
    const sheets = Math.ceil(n / fit.per);
    const used = Math.round((100 * fit.per * p.cell * p.cell) / (fit.w * fit.h));
    let msg = `${fit.cols} × ${fit.rows} = ${fit.per} holders per sheet (${used}% of the piece) · ${n} slides → ${sheets} sheet${sheets === 1 ? "" : "s"}`;
    const auto = autoSetN();
    if (auto) {
      const room = fit.per * acrylic.sheets;
      const free = Math.min(room, CAROUSEL) - n;
      msg = `Equal sets: ${slots.length} image${slots.length === 1 ? "" : "s"} × ${auto} slide${auto === 1 ? "" : "s"} = ${n} of ${room} holders on ${acrylic.sheets} sheet${acrylic.sheets === 1 ? "" : "s"}` +
        (room > CAROUSEL ? ` (carousel holds ${CAROUSEL})` : "") +
        (free > 0 ? `, ${free} left over` : "") +
        (slots.length > Math.min(room, CAROUSEL) ? `. Too many images: add a sheet or remove ${slots.length - Math.min(room, CAROUSEL)}` : "") +
        `. ${msg}`;
    }
    if (sheets > 1 && n % fit.per) msg += `, last one has ${n % fit.per}`;
    // Largest margin that still adds a column or row.
    const tight = (len, k) => (len - (k + 1) * p.cell - k * p.gap) / 2;
    const better = [];
    const mc = tight(fit.w, fit.cols);
    const mr = tight(fit.h, fit.rows);
    if (mc >= 0) better.push([Math.floor(mc * 100) / 100, `${fit.cols + 1} × ${fit.rows}`, (fit.cols + 1) * fit.rows]);
    if (mr >= 0) better.push([Math.floor(mr * 100) / 100, `${fit.cols} × ${fit.rows + 1}`, fit.cols * (fit.rows + 1)]);
    better.sort((a, b) => b[0] - a[0]);
    if (better.length) msg += `. Margin ${better[0][0]} mm or less fits ${better[0][1]} = ${better[0][2]}.`;
    return msg;
  }

  function hint() {
    const ap = sheetParams();
    $("acrylicHint").textContent = acrylicHint(ap, ap.slides);
    $("columns").disabled = !!Laser.sheetFit(ap);
    if (SETS) {
      const n = slots.length;
      const total = ap.slides;
      const fill = total === 80 ? " · fills the 80-slot carousel" : total > 80 ? ` · ${total - 80} more than the 80-slot carousel` : ` · ${80 - total} carousel slots free`;
      sheetHint.textContent = `Sets · ${n} image${n === 1 ? "" : "s"} · ${total} slides${n ? fill : ""} · ${Laser.sheetFit(ap) ? "packed onto the acrylic sheet · downloads save one file per sheet" : `rows ${SET_ROW_GAP} mm apart · downloads save one sheet per row`}`;
      return;
    }
    const p = sheetParams();
    const n = p.slides;
    const sh = Laser.sheetSize(n, p.columns, p);
    sheetHint.textContent = sh.sheets
      ? `${n} cop${n === 1 ? "y" : "ies"} · ${sh.sheets} acrylic sheet${sh.sheets === 1 ? "" : "s"} of ${sh.sheetW}×${sh.sheetH} mm · 49.8 mm holder`
      : `${n} cop${n === 1 ? "y" : "ies"} · ${sh.cols}×${sh.rows} · ${sh.w.toFixed(1)}×${sh.h.toFixed(1)} mm sheet · 49.8 mm holder`;
  }

  function slideLabels(slotIndex) {
    if (slotIndex < 0) return "";
    if (SETS) {
      const st = setStarts();
      const a = String(st[slotIndex] + 1).padStart(2, "0");
      const b = String(st[slotIndex + 1]).padStart(2, "0");
      return a === b ? a : `${a}–${b}`;
    }
    const n = copiesValue();
    const m = slots.length;
    if (!m) return "";
    const nums = [];
    for (let i = 0; i < n; i += 1) if (i % m === slotIndex) nums.push(String(i + 1).padStart(2, "0"));
    return nums.join(" ");
  }

  function slideCount(slotIndex) {
    if (SETS) return slotIndex < 0 ? 0 : setN(slots[slotIndex]);
    const n = copiesValue();
    const m = slots.length;
    if (!m || slotIndex < 0) return 0;
    return Math.floor(n / m) + (slotIndex < n % m ? 1 : 0);
  }

  // ---------------------------------------------------------------- histogram with handles

  function slotHist(slot) {
    if (slot.hist) return slot.hist;
    const bins = new Float32Array(64);
    const bm = slot.bitmap;
    const k = Math.min(1, 200 / Math.max(bm.width, bm.height));
    const w = Math.max(1, Math.round(bm.width * k));
    const h = Math.max(1, Math.round(bm.height * k));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(bm, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    for (let i = 0; i < d.length; i += 4) bins[Math.min(63, ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 4) | 0)] += 1;
    slot.hist = bins;
    return bins;
  }

  const HIST_PAD = 8;
  const HIST_HANDLE = 14;
  let histDrag = null;

  function histGeom() {
    const W = histEl.width;
    const H = histEl.height;
    return { W, H, x0: HIST_PAD, x1: W - HIST_PAD, gh: H - HIST_HANDLE - 4 };
  }

  function midOf(look) {
    const black = look.black || 0;
    const white = look.white == null ? 1 : look.white;
    return black + (white - black) * Math.pow(0.5, Math.max(0.05, look.gamma || 1));
  }

  /** A drawing colour from the stylesheet (skin.css sets them), or the fallback. */
  function inkOf(name, fallback) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  }

  function drawHist() {
    const slot = selectedSlots().find((s) => s.kind === "image") || null;
    const look = slot ? slot.look : templateLook();
    const { W, x0, x1, gh } = histGeom();
    const g = histEl.getContext("2d");
    g.clearRect(0, 0, W, histEl.height);
    g.fillStyle = inkOf("--plot-bg", "rgba(255,255,255,0.04)");
    g.fillRect(x0, 0, x1 - x0, gh);
    const lut = Laser.toneLut(look);
    const span = x1 - x0;
    if (slot) {
      const bins = slotHist(slot);
      const out = new Float32Array(64);
      bins.forEach((b, i) => {
        out[Math.min(63, Math.round(lut[Math.min(255, i * 4 + 2)] * 63))] += b;
      });
      let max = 1;
      for (let i = 0; i < 64; i += 1) max = Math.max(max, bins[i], out[i]);
      const bw = span / 64;
      g.fillStyle = inkOf("--plot-bar", "rgba(255,255,255,0.26)");
      bins.forEach((b, i) => {
        const bh = Math.sqrt(b / max) * (gh - 2);
        g.fillRect(x0 + i * bw, gh - bh, Math.max(1, bw - 0.6), bh);
      });
      g.strokeStyle = inkOf("--plot-out", "rgba(167,139,250,0.95)");
      g.lineWidth = 1.5;
      g.beginPath();
      out.forEach((b, i) => {
        const x = x0 + (i + 0.5) * bw;
        const y = gh - Math.sqrt(b / max) * (gh - 2);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.stroke();
    }
    // Tone curve, input → output.
    g.strokeStyle = inkOf("--plot-curve", "rgba(56,189,248,0.8)");
    g.lineWidth = 1;
    g.setLineDash([3, 3]);
    g.beginPath();
    for (let i = 0; i < 256; i += 1) {
      const x = x0 + (i / 255) * span;
      const y = gh - 1 - lut[i] * (gh - 2);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
    g.setLineDash([]);
    // Handles: black, mid-tone (gamma), white.
    const hx = [look.black || 0, midOf(look), look.white == null ? 1 : look.white];
    const fills = ["#0a0a0a", "#7f7f7f", "#f4f4f5"];
    hx.forEach((v, i) => {
      const x = x0 + v * span;
      g.strokeStyle = inkOf("--plot-guide", "rgba(255,255,255,0.35)");
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, gh);
      g.stroke();
      g.fillStyle = fills[i];
      g.strokeStyle = histDrag && histDrag.which === i ? inkOf("--sel", "#c4b5fd") : inkOf("--plot-handle", "rgba(255,255,255,0.7)");
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(x, gh + 3);
      g.lineTo(x - 6, gh + 1 + HIST_HANDLE);
      g.lineTo(x + 6, gh + 1 + HIST_HANDLE);
      g.closePath();
      g.fill();
      g.stroke();
    });
  }

  function histValue(event) {
    const r = histEl.getBoundingClientRect();
    const { W, x0, x1 } = histGeom();
    const px = ((event.clientX - r.left) / r.width) * W;
    return Math.min(1, Math.max(0, (px - x0) / (x1 - x0)));
  }

  function setNumField(id, v) {
    const el = $(id);
    el.value = String(v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  const currentLook = () => (firstSelected() || { look: templateLook() }).look;

  histEl.addEventListener("pointerdown", (event) => {
    const look = currentLook();
    const v = histValue(event);
    const hx = [look.black || 0, midOf(look), look.white == null ? 1 : look.white];
    let which = 0;
    hx.forEach((h, i) => {
      if (Math.abs(h - v) < Math.abs(hx[which] - v)) which = i;
    });
    histDrag = { which };
    histEl.setPointerCapture(event.pointerId);
    histMove(event);
  });
  function histMove(event) {
    if (!histDrag) return;
    const look = currentLook();
    const v = histValue(event);
    const black = look.black || 0;
    const white = look.white == null ? 1 : look.white;
    if (histDrag.which === 0) setNumField("levelBlack", Math.min(white - 0.02, v).toFixed(2));
    else if (histDrag.which === 2) setNumField("levelWhite", Math.max(black + 0.02, v).toFixed(2));
    else {
      const t = Math.min(0.98, Math.max(0.02, (v - black) / Math.max(0.02, white - black)));
      setNumField("gamma", Math.min(5, Math.max(0.2, Math.log(t) / Math.log(0.5))).toFixed(2));
    }
  }
  histEl.addEventListener("pointermove", histMove);
  const endHist = () => {
    histDrag = null;
    drawHist();
  };
  histEl.addEventListener("pointerup", endHist);
  histEl.addEventListener("pointercancel", endHist);

  // ---------------------------------------------------------------- stats + burn time

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "—";
    if (sec < 60) return `${Math.max(1, Math.round(sec))} s`;
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    if (m < 60) return s ? `${m} min ${s} s` : `${m} min`;
    return `${Math.floor(m / 60)} h ${m % 60} min`;
  }

  function vectorTime(lines) {
    let len = 0;
    let travel = 0;
    let last = null;
    for (const ln of lines) {
      const pts = ln.pts;
      if (!pts || pts.length < 2) continue;
      len += Laser.polylineLen(pts);
      if (last) travel += Math.hypot(pts[0][0] - last[0], pts[0][1] - last[1]);
      last = pts[pts.length - 1];
    }
    return { len, travel, sec: len / Math.max(0.1, sheetOpts.speedScore) + travel / Math.max(0.1, sheetOpts.speedTravel) };
  }

  function drawStats() {
    const slot = firstSelected();
    const cell = slot ? lastCells.find((c) => c.slotId === slot.id) : null;
    const g = statsChart.getContext("2d");
    g.clearRect(0, 0, statsChart.width, statsChart.height);
    statsChart.hidden = true;
    statsTitle.textContent = slot ? (selected.size > 1 ? `${slot.name} (first selected)` : slot.name) : "Result";
    if (!cell) {
      statsLine.textContent = slots.length ? "Not on the sheet. Raise Copies in the Sheet tab." : "Import a still to see stroke counts, coverage and time.";
      return;
    }
    const t = `≈ ${fmtTime(cell.sec)}`;
    if (cell.art === "dither") {
      statsLine.textContent = `${(cell.black * 100).toFixed(1)}% of the window burns · ${cell.rows} rows · ${t}`;
      return;
    }
    if (cell.art === "hatch") {
      const cover = (cell.len * cell.cellP.hatchMm) / (cell.inner.w * cell.inner.h);
      statsLine.textContent = `${cell.lines.length} lines · ${Math.round(cell.len)} mm · ${(cover * 100).toFixed(0)}% coverage · ${t}`;
      return;
    }
    statsLine.textContent = `${cell.lines.length} ${cell.art === "svg" ? "SVG strokes" : "strokes"} · ${Math.round(cell.len)} mm${cell.pitch ? ` · read at ${cell.pitch.toFixed(3)} mm` : ""} · ${t}`;
    if (cell.art !== "trace" || !cell.lines.length) return;
    // Stroke-length distribution on a log scale, with the Min stroke cut-off.
    statsChart.hidden = false;
    const W = statsChart.width;
    const H = statsChart.height;
    const lo = Math.log(0.05);
    const hi = Math.log(100);
    const bins = new Float32Array(48);
    for (const ln of cell.lines) {
      const L = Math.max(0.05, Laser.polylineLen(ln.pts));
      bins[Math.min(47, Math.max(0, Math.floor(((Math.log(L) - lo) / (hi - lo)) * 48)))] += 1;
    }
    let max = 1;
    bins.forEach((b) => (max = Math.max(max, b)));
    const bh = H - 14;
    const bw = W / 48;
    g.fillStyle = inkOf("--plot-strokes", "rgba(91,108,255,0.9)");
    bins.forEach((b, i) => {
      const h = Math.sqrt(b / max) * bh;
      g.fillRect(i * bw, bh - h, Math.max(1, bw - 1), h);
    });
    const mx = ((Math.log(Math.max(0.05, cell.cellP.traceMinMm || 0.05)) - lo) / (hi - lo)) * W;
    g.fillStyle = inkOf("--plot-mark", "#ff5a5a");
    g.fillRect(mx, 0, 2, bh);
    g.fillStyle = inkOf("--plot-text", "rgba(255,255,255,0.6)");
    g.font = `11px ${inkOf("--mono", "system-ui, sans-serif")}`;
    g.textBaseline = "bottom";
    for (const [mm, label] of [[0.1, "0.1"], [1, "1 mm"], [10, "10"], [100, "100"]]) {
      const x = ((Math.log(mm) - lo) / (hi - lo)) * W;
      g.fillText(label, Math.min(W - 26, Math.max(0, x - 6)), H);
    }
  }

  // ---------------------------------------------------------------- Sets: zoom point picker

  /** The selected frame's window size and look, as slide 1 sees it. */
  function pickerFrame(s) {
    const look = Object.assign(Laser.defaults(), FACTORY, sheetOpts, s.look);
    look.rotate = totalRotate(s, look);
    const win = Laser.frameInCell(0, 0, look).inner;
    return { look, w: win.w, h: win.h };
  }

  /** Slide 1 of the first selected row, the boxes the later slides frame (red = last slide) and the zoom point. */
  function drawSetPicker() {
    if (!SETS) return;
    const s = firstSelected();
    const d = s ? s.set.depth : SET_DEPTH;
    setDepthEl.value = String(d);
    setDepthOut.textContent = `${Math.round(d * 10) / 10}×`;
    setDepthEl.disabled = !s;
    const counts = selectedSlots().map(setN);
    const same = counts.length && counts.every((c) => c === counts[0]);
    setCountEl.disabled = !s || !!autoSetN();
    setCountEl.title = autoSetN() ? "Set by Equal sets fill the sheets (Sheet tab). Turn it off to set each image by hand." : "";
    if (document.activeElement !== setCountEl) setCountEl.value = same ? String(counts[0]) : "";
    setCountEl.placeholder = counts.length && !same ? "—" : "";
    const g = setPicker.getContext("2d");
    g.fillStyle = inkOf("--picker-bg", "#1a1a1c");
    g.fillRect(0, 0, setPicker.width, setPicker.height);
    if (!s) return;
    const f = pickerFrame(s);
    setPicker.height = Math.round((setPicker.width * f.h) / f.w);
    const pitch = f.w / setPicker.width;
    g.fillStyle = "#efece6";
    g.fillRect(0, 0, setPicker.width, setPicker.height);
    if (s.kind === "image") {
      g.imageSmoothingQuality = "high";
      drawPlaced(g, rotatedFor(s, f.look.rotate), { x: 0, y: 0, w: f.w, h: f.h }, pitch, f.look, { x: 0, y: 0, z: 1 }, null, true);
    } else if (s.svgImg && s.svgImg.complete && s.svgImg.naturalWidth) {
      const k = Math.min(setPicker.width / s.svgImg.naturalWidth, setPicker.height / s.svgImg.naturalHeight);
      g.drawImage(s.svgImg, (setPicker.width - s.svgImg.naturalWidth * k) / 2, (setPicker.height - s.svgImg.naturalHeight * k) / 2, s.svgImg.naturalWidth * k, s.svgImg.naturalHeight * k);
    }
    const hw = f.w * 0.5;
    const hh = f.h * 0.5;
    const px = (x, y) => [(x + hw) / pitch, (y + hh) / pitch];
    const A = s.set;
    const nSet = setN(s);
    for (let k = 1; k < nSet; k += 1) {
      // Slide k shows picture points A + (s − A) / z for window offsets s.
      const z = setZoomAt(s, k);
      const [x0, y0] = px(A.x + (-hw - A.x) / z, A.y + (-hh - A.y) / z);
      const [x1, y1] = px(A.x + (hw - A.x) / z, A.y + (hh - A.y) / z);
      const last = k === nSet - 1;
      g.strokeStyle = last ? inkOf("--picker-last", "#ff4d4d") : inkOf("--picker-box", "rgba(124, 108, 255, 0.9)");
      g.lineWidth = last ? 2 : 1;
      g.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
    const [ax, ay] = px(A.x, A.y);
    g.strokeStyle = "#fff";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(ax - 9, ay);
    g.lineTo(ax + 9, ay);
    g.moveTo(ax, ay - 9);
    g.lineTo(ax, ay + 9);
    g.stroke();
  }

  let pickerDrag = false;

  /** Click / drag on the picker: that picture point becomes the zoom point of every selected row. */
  function pickAt(event) {
    const s = firstSelected();
    if (!s) return;
    const f = pickerFrame(s);
    const b = setPicker.getBoundingClientRect();
    const x = Math.min(f.w * 0.5, Math.max(-f.w * 0.5, ((event.clientX - b.left) / b.width) * f.w - f.w * 0.5));
    const y = Math.min(f.h * 0.5, Math.max(-f.h * 0.5, ((event.clientY - b.top) / b.height) * f.h - f.h * 0.5));
    for (const t of selectedSlots()) t.set = { ...t.set, x, y };
    drawSetPicker();
    scheduleSoon();
  }

  setPicker.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    pickerDrag = true;
    setPicker.setPointerCapture(event.pointerId);
    pickAt(event);
  });
  setPicker.addEventListener("pointermove", (event) => {
    if (pickerDrag) pickAt(event);
  });
  const endPick = () => {
    if (!pickerDrag) return;
    pickerDrag = false;
    refreshClips();
    rebuild();
  };
  setPicker.addEventListener("pointerup", endPick);
  setPicker.addEventListener("pointercancel", endPick);

  setCountEl.addEventListener("input", () => {
    const n = Math.round(Number(setCountEl.value));
    if (setCountEl.value === "" || !Number.isFinite(n) || n < 1) return;
    for (const t of selectedSlots()) t.set = { ...t.set, n: Math.min(SET_N_MAX, n) };
    drawSetPicker();
    hint();
    refreshClips();
    schedule();
  });

  setDepthEl.addEventListener("input", () => {
    const d = Number(setDepthEl.value);
    if (!Number.isFinite(d)) return;
    for (const t of selectedSlots()) t.set = { ...t.set, depth: d };
    cropZoomEl.value = String(Math.round(d * 100));
    cropZoomEl.placeholder = "";
    drawSetPicker();
    schedule();
  });

  // ---------------------------------------------------------------- selection

  function afterSelect() {
    ensureSelection();
    syncInspector();
    refreshClips();
    if (selected.size) showTab("slide");
    rebuild();
  }

  /** Plain click selects one; Shift adds a range; Ctrl / Cmd adds or drops one. */
  function clickSelect(id, event) {
    const mod = event && (event.ctrlKey || event.metaKey);
    if (event && event.shiftKey && anchorId != null && indexOfId(anchorId) >= 0) {
      const a = indexOfId(anchorId);
      const b = indexOfId(id);
      const range = slots.slice(Math.min(a, b), Math.max(a, b) + 1).map((s) => s.id);
      if (!mod) selected = new Set();
      range.forEach((r) => selected.add(r));
    } else if (mod) {
      if (selected.has(id) && selected.size > 1) selected.delete(id);
      else selected.add(id);
      anchorId = id;
    } else {
      selected = new Set([id]);
      anchorId = id;
    }
    afterSelect();
  }

  function setSelection(ids) {
    selected = new Set(ids);
    anchorId = ids.length ? ids[ids.length - 1] : null;
    afterSelect();
  }

  function targetsFor(slot) {
    return selected.has(slot.id) ? selectedSlots() : [slot];
  }

  // ---------------------------------------------------------------- toast + undo

  let undoState = null;
  let toastTimer = 0;

  function showToast(msg, withUndo) {
    toastMsg.textContent = msg;
    undoBtn.hidden = !withUndo;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(hideToast, withUndo ? 6000 : 2600);
  }

  function hideToast() {
    toast.hidden = true;
    undoBtn.hidden = true;
    if (undoState) {
      for (const r of undoState.items) if (r.slot.thumbUrl) URL.revokeObjectURL(r.slot.thumbUrl);
      undoState = null;
    }
  }

  // ---------------------------------------------------------------- frame actions

  function afterFrameEdit(msg) {
    syncInspector();
    refreshClips();
    hint();
    schedule();
    if (msg) statusEl.textContent = msg;
  }

  function rotateFrames(list, delta) {
    for (const s of list) s.look.rotate = (((s.look.rotate || 0) + delta) % 360 + 360) % 360;
    afterFrameEdit(`Turned ${names(list)} ${delta > 0 ? "right" : "left"} 90°.`);
  }

  function mirrorFrames(list) {
    for (const s of list) s.look.flipH = !s.look.flipH;
    afterFrameEdit(`Mirrored ${names(list)}.`);
  }

  function setMode(list, mode) {
    const imgs = list.filter((s) => s.kind === "image");
    if (!imgs.length) return;
    for (const s of imgs) s.look.art = mode;
    lastLook = { ...imgs[0].look };
    afterFrameEdit(`${MODE_NAME[mode]} · ${names(imgs)}.`);
  }

  function cycleMode(slot) {
    setMode(targetsFor(slot), MODES[(MODES.indexOf(slot.look.art) + 1) % MODES.length]);
  }

  function svgUrl(text) {
    return URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
  }

  function copyName(name) {
    const m = name.match(/^(.*) copy(?: (\d+))?$/);
    if (!m) return `${name} copy`;
    return `${m[1]} copy ${m[2] ? Number(m[2]) + 1 : 2}`;
  }

  function cloneSlot(s) {
    const url = s.kind === "svg" ? svgUrl(s.text) : null;
    const c = {
      ...s,
      id: nextId++,
      name: copyName(s.name),
      look: { ...s.look },
      crop: { ...s.crop },
      set: { ...s.set },
      cache: new Map(),
      thumbCanvas: null,
      thumbKey: "",
      thumbUrl: url,
    };
    if (url) {
      c.svgImg = new Image();
      c.svgImg.src = url;
    }
    if (s.kind === "gen") {
      c.gen = JSON.parse(JSON.stringify(s.gen));
      c.thumbUrl = null;
      genThumb(c);
    }
    return c;
  }

  function duplicateFrames(list) {
    const prevCount = slots.length;
    const prevCopies = copiesValue();
    const made = [];
    for (const s of list) {
      const copy = cloneSlot(s);
      slots.splice(indexOfId(s.id) + 1, 0, copy);
      made.push(copy.id);
    }
    followCount(prevCount, prevCopies, false);
    selected = new Set(made);
    anchorId = made[made.length - 1];
    renderClips();
    afterFrameEdit(`Duplicated ${names(list)}. The copy is selected.`);
  }

  function removeFrames(list) {
    if (!list.length) return;
    hideToast();
    const ids = new Set(list.map((s) => s.id));
    const items = [];
    slots.forEach((s, index) => {
      if (ids.has(s.id)) items.push({ slot: s, index });
    });
    const prevCount = slots.length;
    const prevCopies = copiesValue();
    const prevCols = $("columns").value;
    const firstIdx = items[0].index;
    slots = slots.filter((s) => !ids.has(s.id));
    ids.forEach((id) => selected.delete(id));
    if (!selected.size && slots.length) anchorId = slots[Math.min(firstIdx, slots.length - 1)].id;
    if (!slots.length) {
      copiesEl().value = "1";
      $("columns").value = "1";
    } else followCount(prevCount, prevCopies, false);
    undoState = { items, copies: String(prevCopies), cols: prevCols, wasSelected: [...ids] };
    renderClips();
    syncInspector();
    rebuild();
    const label = items.length === 1 ? items[0].slot.name : `${items.length} frames`;
    statusEl.textContent = `Removed ${label}.`;
    undoBtn.setAttribute("aria-label", `Undo remove ${label}`);
    showToast(`Removed ${label}.`, true);
  }

  function undoRemove() {
    if (!undoState) return;
    const st = undoState;
    undoState = null;
    for (const r of st.items.sort((a, b) => a.index - b.index)) slots.splice(Math.min(r.index, slots.length), 0, r.slot);
    copiesEl().value = st.copies;
    $("columns").value = st.cols;
    selected = new Set(st.wasSelected);
    renderClips();
    syncInspector();
    rebuild();
    const label = st.items.length === 1 ? st.items[0].slot.name : `${st.items.length} frames`;
    statusEl.textContent = `Restored ${label}.`;
    showToast(`Restored ${label}.`, false);
  }

  undoBtn.addEventListener("click", undoRemove);

  let replaceTargetId = null;

  async function replaceFrame(id, files) {
    const idx = indexOfId(id);
    if (idx < 0 || !files.length) return;
    let fresh;
    try {
      fresh = await slotFromFile(files[0], slots[idx].look);
    } catch {
      showToast(`Could not open ${files[0].name}. Use PNG, JPG, WebP or SVG.`, false);
      return;
    }
    const old = slots[idx];
    if (old.kind === "svg" && old.thumbUrl) URL.revokeObjectURL(old.thumbUrl);
    slots[idx] = { ...fresh, id: old.id, look: old.look, crop: old.crop, set: old.set, ver: (old.ver || 0) + 1 };
    const rest = files.slice(1);
    renderClips();
    syncInspector();
    if (rest.length) await addFiles(rest, true, idx + 1);
    else rebuild();
    showToast(`Replaced ${old.name} with ${fresh.name}. Settings and crop kept.`, false);
  }

  replaceInput.addEventListener("change", () => {
    const files = [...replaceInput.files];
    replaceInput.value = "";
    if (replaceTargetId != null && files.length) replaceFrame(replaceTargetId, files);
    replaceTargetId = null;
  });

  function moveClip(from, to) {
    if (from < 0 || to < 0 || from === to || from >= slots.length || to >= slots.length) return;
    const [item] = slots.splice(from, 1);
    slots.splice(to, 0, item);
    renderClips();
    const btn = clipsEl.querySelectorAll(".clip")[to];
    if (btn) btn.focus();
    syncInspector();
    rebuild();
  }

  /** Move a group so it lands before / after the target, in the old order. */
  function moveIds(ids, targetId, after) {
    if (!ids.length || ids.includes(targetId)) return;
    const set = new Set(ids);
    const moving = slots.filter((s) => set.has(s.id));
    const rest = slots.filter((s) => !set.has(s.id));
    let at = rest.findIndex((s) => s.id === targetId);
    if (after) at += 1;
    rest.splice(at, 0, ...moving);
    slots = rest;
    renderClips();
    syncInspector();
    rebuild();
  }

  // Inspector actions
  $("applyAll").addEventListener("click", () => {
    const src = firstSelected();
    if (!src) return;
    for (const s of slots) if (s !== src) s.look = { ...src.look };
    afterFrameEdit();
    showToast(`Gave all ${slots.length} frames the settings of ${src.name}.`, false);
  });
  $("copyLook").addEventListener("click", () => {
    const src = firstSelected();
    if (!src) return;
    clipboardLook = { ...src.look };
    $("pasteLook").disabled = false;
    showToast(`Copied the settings of ${src.name}.`, false);
  });
  $("pasteLook").addEventListener("click", () => {
    if (!clipboardLook) return;
    const list = selectedSlots();
    for (const s of list) s.look = { ...clipboardLook };
    afterFrameEdit();
    showToast(`Pasted settings onto ${names(list)}.`, false);
  });
  $("resetLook").addEventListener("click", () => {
    const base = { ...FACTORY, ...(savedDefault || {}) };
    const list = selectedSlots();
    if (!list.length) pendingLook = { ...base };
    for (const s of list) s.look = { ...base };
    afterFrameEdit();
    showToast(`${list.length ? names(list) : "New frames"} back to ${savedDefault ? "your saved default" : "factory settings"}.`, false);
  });
  $("saveDefault").addEventListener("click", () => {
    const src = firstSelected();
    savedDefault = { ...(src ? src.look : templateLook()) };
    store.set("aadisc.default", savedDefault);
    updateScope();
    showToast("Saved. New imports start with these settings.", false);
  });

  // ---------------------------------------------------------------- drawing photos

  function rotatedFor(slot, deg) {
    const r = ((deg % 360) + 360) % 360;
    if (r === 0) return slot.bitmap;
    if (slot.rotated && slot.rotated.deg === r && slot.rotated.ver === slot.ver) return slot.rotated.canvas;
    const bm = slot.bitmap;
    const swap = r === 90 || r === 270;
    const c = document.createElement("canvas");
    c.width = swap ? bm.height : bm.width;
    c.height = swap ? bm.width : bm.height;
    const g = c.getContext("2d");
    if (r === 90) {
      g.translate(c.width, 0);
      g.rotate(Math.PI / 2);
    } else if (r === 180) {
      g.translate(c.width, c.height);
      g.rotate(Math.PI);
    } else {
      g.translate(0, c.height);
      g.rotate(-Math.PI / 2);
    }
    g.drawImage(bm, 0, 0);
    slot.rotated = { deg: r, ver: slot.ver, canvas: c };
    return c;
  }

  /**
   * Draw a pre-rotated source placed in window `dest` (mm) into a canvas whose top-left is `view` (mm),
   * at `pitch` mm per pixel. Mirroring is about the window centre; crop offsets are screen-space.
   */
  function drawPlaced(g, src, dest, pitch, p, crop, view, clip) {
    const vx = view ? view.x : dest.x;
    const vy = view ? view.y : dest.y;
    const pl = Laser.placeImage(src.width, src.height, dest, p.place, p.tilt, crop);
    const cx = (dest.x + dest.w * 0.5 - vx) / pitch;
    const cy = (dest.y + dest.h * 0.5 - vy) / pitch;
    const ox = (pl.cx - (dest.x + dest.w * 0.5)) / pitch;
    const oy = (pl.cy - (dest.y + dest.h * 0.5)) / pitch;
    g.save();
    if (clip) {
      g.beginPath();
      g.rect((dest.x - vx) / pitch, (dest.y - vy) / pitch, dest.w / pitch, dest.h / pitch);
      g.clip();
    }
    g.translate(cx, cy);
    g.scale(p.flipH ? -1 : 1, p.flipV ? -1 : 1);
    g.translate(p.flipH ? -ox : ox, p.flipV ? -oy : oy);
    g.rotate(pl.angle);
    g.scale(pl.sx / pitch, pl.sy / pitch);
    g.drawImage(src, -src.width * 0.5, -src.height * 0.5);
    g.restore();
  }

  function updateThumb(slot) {
    if (slot.kind !== "image") return;
    const look = slot.look;
    const rot = totalRotate(slot, look);
    const key = JSON.stringify([slot.ver, rot, look.place, look.tilt, look.flipH, look.flipV, slot.crop]);
    if (slot.thumbCanvas && slot.thumbKey === key) return;
    const c = slot.thumbCanvas || document.createElement("canvas");
    c.width = 180;
    c.height = 120;
    const g = c.getContext("2d");
    g.fillStyle = "#16171a";
    g.fillRect(0, 0, 180, 120);
    g.imageSmoothingQuality = "high";
    drawPlaced(g, rotatedFor(slot, rot), { x: 0, y: 0, w: 36, h: 24 }, 0.2, { ...look, rotate: rot }, slot.crop, null, true);
    slot.thumbCanvas = c;
    slot.thumbKey = key;
  }

  // ---------------------------------------------------------------- tray rendering

  function icon(name) {
    return `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function toolButton(cls, iconName, label, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls;
    b.innerHTML = icon(iconName);
    b.title = label;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick(event);
    });
    return b;
  }

  let dragIds = [];

  function clearInsert() {
    clipsEl.querySelectorAll(".is-insert-before, .is-insert-after").forEach((el) => el.classList.remove("is-insert-before", "is-insert-after"));
  }

  function insertSide(li, event) {
    const r = li.getBoundingClientRect();
    return tray.dataset.view === "list" ? event.clientY > r.top + r.height / 2 : event.clientX > r.left + r.width / 2;
  }

  function buildClip(slot) {
    const li = document.createElement("li");
    li.className = "clip-item";
    li.dataset.id = String(slot.id);
    const get = () => slotById(slot.id);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "clip";
    btn.draggable = true;
    btn.innerHTML =
      '<span class="mount"><span class="thumb"></span><span class="tick" aria-hidden="true"></span></span>' +
      '<span class="cap"><span class="n" aria-hidden="true"></span><span class="nm" aria-hidden="true"></span></span>' +
      '<span class="meta" aria-hidden="true"></span><span class="burnbar" aria-hidden="true"><i></i></span>';
    const thumb = btn.querySelector(".thumb");
    if (slot.kind === "image") {
      updateThumb(slot);
      thumb.appendChild(slot.thumbCanvas);
    } else {
      const img = new Image();
      img.src = slot.thumbUrl;
      img.alt = "";
      img.className = "is-svg";
      thumb.appendChild(img);
    }

    btn.addEventListener("click", (event) => clickSelect(slot.id, event));
    btn.addEventListener("keydown", (event) => {
      const i = indexOfId(slot.id);
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        moveClip(i, i - 1);
      } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        moveClip(i, i + 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        moveClip(i, 0);
      } else if (event.key === "End") {
        event.preventDefault();
        moveClip(i, slots.length - 1);
      }
    });
    btn.addEventListener("dragstart", (event) => {
      // Resizing the tray moves thumbs under the pointer; that must not start a frame drag.
      if (gripDrag) {
        event.preventDefault();
        return;
      }
      if (!selected.has(slot.id)) {
        selected = new Set([slot.id]);
        anchorId = slot.id;
        afterSelect();
      }
      dragIds = slots.filter((s) => selected.has(s.id)).map((s) => s.id);
      clipsEl.querySelectorAll(".clip-item").forEach((el) => {
        if (dragIds.includes(Number(el.dataset.id))) el.classList.add("is-drag");
      });
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", "frame");
    });
    btn.addEventListener("dragend", () => {
      clipsEl.querySelectorAll(".is-drag, .is-target").forEach((el) => el.classList.remove("is-drag", "is-target"));
      clearInsert();
      dragIds = [];
    });
    li.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.stopPropagation();
      clearInsert();
      if (dragIds.length) {
        event.dataTransfer.dropEffect = "move";
        if (!dragIds.includes(slot.id)) li.classList.add(insertSide(li, event) ? "is-insert-after" : "is-insert-before");
      } else {
        event.dataTransfer.dropEffect = "copy";
        li.classList.add("is-target");
      }
    });
    li.addEventListener("dragleave", () => {
      li.classList.remove("is-target", "is-insert-before", "is-insert-after");
    });
    li.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const after = insertSide(li, event);
      li.classList.remove("is-target");
      clearInsert();
      tray.classList.remove("is-over");
      const files = [...(event.dataTransfer?.files || [])];
      if (files.length) {
        // A file dropped on a frame replaces it; extra files go in after it.
        replaceFrame(slot.id, files);
        return;
      }
      if (dragIds.length) moveIds(dragIds, slot.id, after);
    });

    const badge = document.createElement("button");
    badge.type = "button";
    badge.className = "badge";
    badge.addEventListener("click", (event) => {
      event.stopPropagation();
      const s = get();
      if (s && s.kind === "image") cycleMode(s);
    });
    const rm = toolButton("clip-remove", "remove", `Remove ${slot.name}`, () => removeFrames(targetsFor(get())));
    const tools = document.createElement("div");
    tools.className = "tools";
    tools.append(
      toolButton("tool", "rotl", "Rotate left (Shift+R)", () => rotateFrames(targetsFor(get()), -90)),
      toolButton("tool", "rotr", "Rotate right (R)", () => rotateFrames(targetsFor(get()), 90)),
      toolButton("tool", "mirror", "Mirror (M)", () => mirrorFrames(targetsFor(get()))),
      toolButton("tool", "dup", "Duplicate (D)", () => duplicateFrames(targetsFor(get()))),
      toolButton("tool", "replace", "Replace file, keep settings", () => {
        replaceTargetId = slot.id;
        replaceInput.click();
      })
    );
    li.append(btn, badge, rm, tools);
    return li;
  }

  function addTile() {
    const li = document.createElement("li");
    li.className = "add-item";
    const label = document.createElement("label");
    label.className = "add-tile";
    label.htmlFor = "file";
    label.innerHTML = `${icon("plus")}<span class="add-text"></span>`;
    label.tabIndex = 0;
    label.setAttribute("role", "button");
    label.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        fileInput.click();
      }
    });
    li.appendChild(label);
    return li;
  }

  /** Tray tile that opens the Generate menu (presets and how many frames to make). */
  function genTile() {
    const li = document.createElement("li");
    li.className = "add-item gen-item";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "add-tile";
    btn.id = "genTileBtn";
    btn.setAttribute("aria-controls", "genMenu");
    btn.innerHTML = `${icon("plus")}<span class="add-text-gen">Generate</span>`;
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleGenMenu(btn);
    });
    li.appendChild(btn);
    return li;
  }

  const genMenu = $("genMenu");
  function buildGenMenu() {
    const list = $("genPresets");
    list.replaceChildren();
    const groups = [...new Set(Gen.PRESETS.map((p) => p.group))];
    for (const g of groups) {
      const head = document.createElement("p");
      head.className = "pop-title";
      head.textContent = g;
      list.appendChild(head);
      for (const p of Gen.PRESETS.filter((q) => q.group === g)) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "ghost gen-preset";
        b.dataset.preset = p.id;
        b.textContent = p.name;
        b.addEventListener("click", () => {
          const count = Math.max(1, Math.min(80, parseInt($("genCount").value, 10) || 1));
          addGenFrames(p.id, count);
        });
        list.appendChild(b);
      }
    }
  }
  /** Generate lives in the side panel; the tray tile brings it into view. */
  function toggleGenMenu() {
    genMenu.scrollIntoView({ block: "nearest", behavior: "smooth" });
    genMenu.classList.remove("is-flash");
    void genMenu.offsetWidth;
    genMenu.classList.add("is-flash");
    $("genCount").focus({ preventScroll: true });
  }

  function renderClips() {
    for (const s of slots) if (s.thumbCanvas && s.thumbCanvas.parentNode) s.thumbCanvas.remove();
    clipsEl.replaceChildren(...slots.map(buildClip), addTile(), genTile());
    refreshClips();
  }

  function refreshClips() {
    ensureSelection();
    const n = slots.length;
    clipsEl.setAttribute("aria-label", n ? `Frames, ${n} item${n === 1 ? "" : "s"}` : "Frames, empty");
    const items = clipsEl.querySelectorAll(".clip-item");
    if (items.length !== n || [...items].some((el, i) => Number(el.dataset.id) !== slots[i].id) || !clipsEl.querySelector(".add-item")) {
      renderClips();
      return;
    }
    const maxSec = Math.max(1e-6, ...slots.map((s) => s.sec || 0));
    tray.classList.toggle("is-multi", selected.size > 1);
    items.forEach((li, i) => {
      const s = slots[i];
      const look = s.look;
      const rot = totalRotate(s, look);
      const isSel = selected.has(s.id);
      const nums = slideLabels(i);
      const count = slideCount(i);
      li.classList.toggle("is-selected", isSel);
      li.dataset.mode = s.kind === "svg" || s.kind === "gen" ? s.kind : look.art;
      const btn = li.querySelector(".clip");
      btn.classList.toggle("is-current", isSel);
      btn.setAttribute("aria-pressed", isSel ? "true" : "false");
      li.querySelector(".n").textContent = SETS ? nums : count ? nums.split(" ")[0] + (count > 1 ? ` ×${count}` : "") : "—";
      li.querySelector(".nm").textContent = s.name;
      const metaBits = [s.kind === "svg" ? "SVG" : s.kind === "gen" ? `Generate · seed ${s.gen.seed}` : MODE_NAME[look.art], `${rot}°`];
      if (look.flipH) metaBits.push("mirrored");
      if (SETS) metaBits.push(`${setN(s)} slides · zoom ${Math.round(s.set.depth * 10) / 10}×`);
      else if ((s.crop.z || 1) !== 1 || s.crop.x || s.crop.y) metaBits.push(`crop ${Math.round((s.crop.z || 1) * 100)}%`);
      if (s.sec) metaBits.push(`≈ ${fmtTime(s.sec)}`);
      li.querySelector(".meta").textContent = metaBits.join(" · ");
      const bar = li.querySelector(".burnbar i");
      bar.style.inlineSize = `${s.sec ? Math.max(4, (s.sec / maxSec) * 100) : 0}%`;
      li.querySelector(".burnbar").title = s.sec ? `About ${fmtTime(s.sec)} on the laser` : "";
      btn.setAttribute(
        "aria-label",
        `${s.name}, ${nums ? `slides ${nums}` : "not on the sheet"}, ${metaBits.join(", ")}. ${isSel ? "Selected. " : ""}Arrow keys to reorder.`
      );
      const badge = li.querySelector(".badge");
      if (s.kind === "svg") {
        badge.textContent = "SVG";
        badge.disabled = true;
        badge.setAttribute("aria-label", "SVG strokes");
        badge.title = "SVG strokes — mode does not apply";
      } else if (s.kind === "gen") {
        badge.textContent = "GEN";
        badge.disabled = true;
        badge.setAttribute("aria-label", "Generated strokes");
        badge.title = "Generated — edit it in the Generate section of the Frame tab";
      } else {
        badge.disabled = false;
        badge.textContent = MODE_NAME[look.art] || "Line";
        const next = MODE_NAME[MODES[(MODES.indexOf(look.art) + 1) % 3]];
        badge.setAttribute("aria-label", `Mode ${MODE_NAME[look.art]} for ${s.name}. Click for ${next}`);
        badge.title = `Click for ${next}`;
      }
      const thumb = li.querySelector(".thumb");
      if (s.kind === "image") {
        updateThumb(s);
        if (thumb.firstChild !== s.thumbCanvas) thumb.replaceChildren(s.thumbCanvas);
      } else {
        const img = thumb.querySelector("img");
        if (img && s.kind === "gen" && s.thumbUrl && img.getAttribute("src") !== s.thumbUrl) img.src = s.thumbUrl;
        if (img) img.style.transform = `rotate(${rot}deg) scale(${look.flipH ? -1 : 1}, ${look.flipV ? -1 : 1})`;
      }
    });
    const addText = clipsEl.querySelector(".add-text");
    if (addText) addText.textContent = n ? "Add" : "Drop stills or SVGs here, or click to add";
    updateScope();
    if (window.Manual) Manual.update();
  }

  // ---------------------------------------------------------------- tray size / view

  const trayState = Object.assign({ size: "s", view: "grid", h: 0, collapsed: false }, store.get("aadisc.tray", {}));
  const saveTray = () => store.set("aadisc.tray", trayState);

  function applyTray() {
    tray.dataset.size = ["s", "m", "l"].includes(trayState.size) ? trayState.size : "s";
    tray.dataset.view = trayState.view === "list" ? "list" : "grid";
    tray.classList.toggle("is-collapsed", !!trayState.collapsed);
    tray.classList.toggle("is-tall", trayState.h > 0);
    if (trayState.h > 0) tray.style.setProperty("--tray-h", `${Math.round(trayState.h)}px`);
    else tray.style.removeProperty("--tray-h");
    tray.querySelectorAll(".size-seg [data-size]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.size === tray.dataset.size ? "true" : "false"));
    $("trayList").setAttribute("aria-pressed", tray.dataset.view === "list" ? "true" : "false");
    const col = $("trayCollapse");
    col.setAttribute("aria-expanded", trayState.collapsed ? "false" : "true");
    col.setAttribute("aria-label", trayState.collapsed ? "Show tray" : "Hide tray");
    col.title = trayState.collapsed ? "Show tray" : "Hide tray";
  }

  tray.querySelectorAll(".size-seg [data-size]").forEach((b) =>
    b.addEventListener("click", () => {
      trayState.size = b.dataset.size;
      trayState.collapsed = false;
      applyTray();
      saveTray();
    })
  );
  $("trayList").addEventListener("click", () => {
    trayState.view = trayState.view === "list" ? "grid" : "list";
    trayState.collapsed = false;
    applyTray();
    saveTray();
  });
  $("trayCollapse").addEventListener("click", () => {
    trayState.collapsed = !trayState.collapsed;
    applyTray();
    saveTray();
  });
  $("selectAll").addEventListener("click", () => setSelection(slots.map((s) => s.id)));

  const grip = $("trayGrip");
  const maxTrayH = () => Math.max(120, window.innerHeight * 0.55);
  function setTrayH(h) {
    trayState.h = h <= 0 ? 0 : Math.min(maxTrayH(), Math.max(56, h));
    trayState.collapsed = false;
    applyTray();
  }
  grip.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    gripDrag = { y: event.clientY, h: trayBody.getBoundingClientRect().height };
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener("pointermove", (event) => {
    if (gripDrag) setTrayH(gripDrag.h + (gripDrag.y - event.clientY));
  });
  const endGrip = () => {
    if (!gripDrag) return;
    gripDrag = null;
    saveTray();
  };
  grip.addEventListener("pointerup", endGrip);
  grip.addEventListener("pointercancel", endGrip);
  grip.addEventListener("dblclick", () => {
    setTrayH(0);
    saveTray();
  });
  grip.addEventListener("keydown", (event) => {
    const h = trayState.h || trayBody.getBoundingClientRect().height;
    if (event.key === "ArrowUp") setTrayH(h + 24);
    else if (event.key === "ArrowDown") setTrayH(h - 24);
    else if (event.key === "Home") setTrayH(0);
    else return;
    event.preventDefault();
    saveTray();
  });
  applyTray();
  // The undo toast floats just above the tray, whatever its height.
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => document.documentElement.style.setProperty("--tray-total", `${tray.offsetHeight}px`)).observe(tray);
  }

  // ---------------------------------------------------------------- downloads

  function triggerSave(name, blob) {
    if (typeof navigator.msSaveOrOpenBlob === "function") {
      navigator.msSaveOrOpenBlob(blob, name);
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.rel = "noopener";
    a.style.display = "none";
    document.body.appendChild(a);
    a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    window.setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 4000);
  }

  function downloadText(name, text) {
    if (!text) {
      statusEl.textContent = "Nothing to download.";
      return;
    }
    triggerSave(name, new Blob([text], { type: "application/octet-stream" }));
  }

  // ---------------------------------------------------------------- preview

  function previewSvg() {
    return preview.querySelector("svg");
  }

  function drawPreview(job, layers, p) {
    sheetMm = { w: job.sheet.w, h: job.sheet.h };
    lastLayers = layers || [];
    const vis = Laser.vectorLayers(p.slides, p.columns, { ...p, forPreview: true }, job.score || lastScore || []);
    preview.innerHTML = vis.svg.replace(/^<\?xml[^>]*>\s*/i, "");
    const svg = previewSvg();
    if (svg && job.labels && job.labels.length) {
      for (const lb of job.labels) {
        const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
        t.setAttribute("x", Laser.fmt(lb.x));
        t.setAttribute("y", Laser.fmt(lb.y));
        t.setAttribute("fill", Laser.SCORE);
        t.setAttribute("stroke", "none");
        t.setAttribute("font-size", "2.4");
        t.textContent = lb.text;
        svg.appendChild(t);
      }
    }
    if (svg && previewKind === "job" && slots.length && Laser.sheetFit(p)) {
      // Slide number (carousel slot) on each holder, screen only, so cut pieces can be loaded in order.
      for (let i = 0; i < p.slides; i += 1) {
        if (!slotAt(i)) continue;
        const o = Laser.cellAt(i, p.slides, p.columns, p);
        const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
        t.setAttribute("x", Laser.fmt(o.x + p.cell - 5));
        t.setAttribute("y", Laser.fmt(o.y + p.cell - 2.2));
        t.setAttribute("text-anchor", "end");
        t.setAttribute("class", "slot-no");
        t.textContent = String(i + 1).padStart(2, "0");
        svg.appendChild(t);
      }
    }
    if (svg && previewKind === "job" && slots.length) {
      for (let i = 0; i < p.slides; i += 1) {
        const slot = slotAt(i);
        if (!slot || !selected.has(slot.id)) continue;
        const o = Laser.cellAt(i, p.slides, p.columns, p);
        const r = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        r.setAttribute("x", Laser.fmt(o.x + 0.4));
        r.setAttribute("y", Laser.fmt(o.y + 0.4));
        r.setAttribute("width", Laser.fmt(p.cell - 0.8));
        r.setAttribute("height", Laser.fmt(p.cell - 0.8));
        r.setAttribute("rx", "3.8");
        r.setAttribute("class", "sel-ring");
        svg.appendChild(r);
      }
    }
    applyZoom();
    drawViz();
  }

  function layoutLayers() {
    preview.querySelectorAll("canvas.layer").forEach((el) => el.remove());
    const svg = previewSvg();
    if (!svg || !lastLayers.length) return;
    const k = BASE * zoom;
    for (const im of lastLayers) {
      const c = im.canvas;
      c.className = `layer ${im.cls}`;
      c.style.left = `${im.x * k}px`;
      c.style.top = `${im.y * k}px`;
      c.style.width = `${im.w * k}px`;
      c.style.height = `${im.h * k}px`;
      if (im.cls === "ov-split") c.style.clipPath = `inset(0 ${100 - Number(splitPos.value)}% 0 0)`;
      if (im.above) preview.appendChild(c);
      else preview.insertBefore(c, svg);
    }
  }

  function applyZoom(anchor) {
    const svg = previewSvg();
    if (!svg) return;
    const nextW = Math.max(1, sheetMm.w * BASE * zoom);
    const nextH = Math.max(1, sheetMm.h * BASE * zoom);
    let fracX = 0.5;
    let fracY = 0.5;
    if (anchor && Number.isFinite(anchor.clientX)) {
      const before = preview.getBoundingClientRect();
      if (before.width > 1 && before.height > 1) {
        fracX = (anchor.clientX - before.left) / before.width;
        fracY = (anchor.clientY - before.top) / before.height;
      }
    }
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.style.width = `${nextW}px`;
    svg.style.height = `${nextH}px`;
    layoutLayers();
    if (anchor && Number.isFinite(anchor.clientX)) {
      const after = preview.getBoundingClientRect();
      viewport.scrollLeft += after.left + fracX * after.width - anchor.clientX;
      viewport.scrollTop += after.top + fracY * after.height - anchor.clientY;
    }
    zoomPct.textContent = `${Math.round(zoom * 100)}%`;
    placeLoupe();
  }

  function setZoom(next, anchor) {
    zoom = Math.min(ZMAX, Math.max(ZMIN, next));
    applyZoom(anchor);
  }

  function zoomFit() {
    const grout = 96;
    const vw = Math.max(80, viewport.clientWidth - grout);
    const vh = Math.max(80, viewport.clientHeight - grout);
    zoom = Math.min(ZMAX, Math.max(ZMIN, Math.min(vw / Math.max(sheetMm.w * BASE, 1), vh / Math.max(sheetMm.h * BASE, 1))));
    applyZoom();
    viewport.scrollLeft = 0;
    viewport.scrollTop = 0;
  }

  function columnsForViewport(n) {
    n = Math.max(1, n | 0);
    const vw = Math.max(80, viewport.clientWidth || 1);
    const vh = Math.max(80, viewport.clientHeight || 1);
    const aspect = vw / vh;
    const guess = Math.sqrt(n * aspect);
    let best = Math.max(1, Math.min(n, Math.round(guess)));
    let bestScore = Infinity;
    const lo = Math.max(1, best - 4);
    const hi = Math.min(n, best + 4);
    for (let c = lo; c <= hi; c += 1) {
      const r = Math.ceil(n / c);
      const err = Math.abs(Math.log(c / r / aspect));
      const score = err + (c * r - n) * 0.03;
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  }

  let framedGrid = "";

  function frameGridIfChanged(p) {
    const key = [p.slides, p.columns, p.sheetW, p.sheetH, p.margin].join();
    if (key === framedGrid) return;
    framedGrid = key;
    requestAnimationFrame(() => zoomFit());
  }

  // ---------------------------------------------------------------- visualisation layers

  /** The view being drawn, including the temporary edge map while Detail is hovered. */
  function effectiveView() {
    if (hoverKey === "edgeDetail") return "edges";
    return viewMode;
  }

  function overlayFor(slot, cellP, inner, mode) {
    const pitch = mode === "edges" ? 0.06 : 0.1;
    const photoLike = mode === "photo" || mode === "split";
    const key = JSON.stringify([
      "ov",
      photoLike ? "photo" : mode,
      slot.ver,
      inner,
      cellP.crop,
      pick(cellP, PLACE_KEYS),
      photoLike ? 0 : pick(cellP, TONE_KEYS),
      mode === "edges" ? [cellP.edgeDetail, cellP.traceBlur] : 0,
    ]);
    return cached(slot, key, () => {
      if (photoLike) {
        const c = document.createElement("canvas");
        c.width = Math.round(inner.w / pitch);
        c.height = Math.round(inner.h / pitch);
        const g = c.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height);
        g.imageSmoothingQuality = "high";
        drawPlaced(g, rotatedFor(slot, cellP.rotate), inner, pitch, cellP, cellP.crop, null, true);
        return c;
      }
      const rast = rasterPhoto(slot, inner, cellP, pitch);
      const img = new ImageData(rast.dw, rast.dh);
      if (mode === "tone") {
        for (let i = 0; i < rast.gray.length; i += 1) {
          const v = Math.round(rast.gray[i] * 255);
          img.data[i * 4] = v;
          img.data[i * 4 + 1] = v;
          img.data[i * 4 + 2] = v;
          img.data[i * 4 + 3] = 255;
        }
      } else {
        const es = Laser.edgeStrength(rast.gray, rast.dw, rast.dh, cellP.edgeDetail, cellP.traceBlur);
        for (let i = 0; i < es.mag.length; i += 1) {
          const m = es.mag[i];
          const j = i * 4;
          if (m >= es.hi) {
            img.data[j] = 255;
            img.data[j + 1] = 106;
            img.data[j + 2] = 40;
          } else if (m >= es.lo) {
            img.data[j] = 245;
            img.data[j + 1] = 180;
            img.data[j + 2] = 70;
          } else {
            const v = Math.round(Math.min(1, m / Math.max(1e-3, es.lo)) * 120);
            img.data[j] = v;
            img.data[j + 1] = v;
            img.data[j + 2] = v + 8;
          }
          img.data[j + 3] = 255;
        }
      }
      rast.canvas.getContext("2d").putImageData(img, 0, 0);
      return rast.canvas;
    });
  }

  const rectOf = (r) => ({ x: r.x, y: r.y, w: r.w, h: r.h });

  function cloneCanvas(src) {
    // A cached canvas can only sit in one place in the page.
    const c = document.createElement("canvas");
    c.width = src.width;
    c.height = src.height;
    c.getContext("2d").drawImage(src, 0, 0);
    return c;
  }

  /** Canvases under (or over) the vector preview for the current view. */
  function viewLayers(p) {
    const mode = effectiveView();
    const out = [];
    const used = new Set();
    const once = (canvas) => {
      if (used.has(canvas)) return cloneCanvas(canvas);
      used.add(canvas);
      return canvas;
    };
    for (const c of lastCells) {
      if (c.dither && (mode === "result" || mode === "split")) out.push({ canvas: once(c.dither), ...rectOf(c.inner), cls: "engrave" });
    }
    if (mode !== "result") {
      const onlySel = hoverKey === "edgeDetail";
      for (const c of lastCells) {
        const slot = slotById(c.slotId);
        if (!slot || slot.kind !== "image") continue;
        if (onlySel && !selected.has(slot.id)) continue;
        out.push({ canvas: once(overlayFor(slot, c.cellP, c.inner, mode)), ...rectOf(c.inner), cls: `ov-${mode}`, above: mode === "split" });
      }
    }
    // Crop ghost: the whole photo, faded, around the window while it is being moved.
    if (ghostId != null) {
      const c = lastCells.find((x) => x.slotId === ghostId);
      const slot = slotById(ghostId);
      if (c && slot && slot.kind === "image") {
        const cell = { x: c.origin.x, y: c.origin.y, w: p.cell, h: p.cell };
        const pitch = 0.2;
        const g0 = document.createElement("canvas");
        g0.width = Math.round(cell.w / pitch);
        g0.height = Math.round(cell.h / pitch);
        drawPlaced(g0.getContext("2d"), rotatedFor(slot, c.cellP.rotate), c.inner, pitch, c.cellP, c.cellP.crop, cell, false);
        out.push({ canvas: g0, ...cell, cls: "ov-ghost" });
      }
    }
    return out;
  }

  function refreshView() {
    if (previewKind !== "job" || !lastParams) return;
    lastLayers = viewLayers(lastParams);
    layoutLayers();
    drawViz();
  }

  /** Hover previews drawn over the sheet for the setting under the pointer. */
  function drawViz() {
    const svg = previewSvg();
    if (!svg) return;
    svg.querySelector("#viz")?.remove();
    hideLoupe();
    if (!hoverKey || previewKind !== "job") return;
    const NS = "http://www.w3.org/2000/svg";
    const g = document.createElementNS(NS, "g");
    g.id = "viz";
    const cells = lastCells.filter((c) => selected.has(c.slotId));
    let note = "";
    const dot = (x, y, r, cls) => {
      const el = document.createElementNS(NS, "circle");
      el.setAttribute("cx", Laser.fmt(x));
      el.setAttribute("cy", Laser.fmt(y));
      el.setAttribute("r", Laser.fmt(r));
      el.setAttribute("class", cls);
      g.appendChild(el);
    };
    if (hoverKey === "traceMinMm") {
      let n = 0;
      for (const c of cells) {
        if (c.art !== "trace") continue;
        const slot = slotById(c.slotId);
        const all = traceLines(slot, c.inner, { ...c.cellP, traceMinMm: 0 }, c.pitch);
        const min = c.cellP.traceMinMm || 0;
        let d = "";
        for (const ln of all) {
          if (Laser.polylineLen(ln.pts) >= min) continue;
          n += 1;
          d += ln.pts.map((pt, i) => `${i ? "L" : "M"}${Laser.fmt(pt[0])},${Laser.fmt(pt[1])}`).join("");
        }
        if (d) {
          const el = document.createElementNS(NS, "path");
          el.setAttribute("d", d);
          el.setAttribute("class", "viz-drop");
          g.appendChild(el);
        }
      }
      note = `Min stroke: ${n} short stroke${n === 1 ? "" : "s"} dropped (red).`;
    } else if (hoverKey === "lineLengthMm") {
      let n = 0;
      for (const c of cells) {
        if (c.art !== "trace") continue;
        for (const ln of c.lines) {
          if (ln.closed) continue;
          const a = ln.pts[0];
          const b = ln.pts[ln.pts.length - 1];
          dot(a[0], a[1], 0.22, "viz-end");
          dot(b[0], b[1], 0.22, "viz-end");
          n += 2;
        }
      }
      note = `Join gap: ${n} open ends (amber). Ends closer than the gap are joined.`;
    } else if (hoverKey === "traceSimplify") {
      let n = 0;
      outer: for (const c of cells) {
        if (c.art !== "trace") continue;
        for (const ln of c.lines) {
          for (const pt of ln.pts) {
            if (n > 6000) break outer;
            dot(pt[0], pt[1], 0.09, "viz-pt");
            n += 1;
          }
        }
      }
      note = `Simplify: ${n} points kept.`;
    } else if (hoverKey === "edgeDetail") {
      note = "Detail: orange edges pass and become lines; grey ones are too weak.";
    } else if (hoverKey === "hatchMm" || hoverKey === "mmPerDot") {
      showLoupe(cells.find((c) => c.art === (hoverKey === "hatchMm" ? "hatch" : "dither")));
    }
    if (g.childNodes.length) svg.appendChild(g);
    if (note) statusEl.textContent = note;
  }

  // Loupe: a 4 mm close-up at real pitch over the selected frame's window.
  const LOUPE_MM = 4;
  let loupeCell = null;

  function hideLoupe() {
    loupe.hidden = true;
    loupeCell = null;
  }

  function showLoupe(cell) {
    if (!cell) return;
    loupeCell = cell;
    const cv = loupe.querySelector("canvas");
    const g = cv.getContext("2d");
    const S = cv.width;
    const k = S / LOUPE_MM;
    const x0 = cell.inner.x + cell.inner.w / 2 - LOUPE_MM / 2;
    const y0 = cell.inner.y + cell.inner.h / 2 - LOUPE_MM / 2;
    g.fillStyle = "#efece6";
    g.fillRect(0, 0, S, S);
    if (cell.art === "dither" && cell.dither) {
      const pitch = cell.cellP.mmPerDot;
      g.imageSmoothingEnabled = false;
      g.drawImage(cell.dither, (x0 - cell.inner.x) / pitch, (y0 - cell.inner.y) / pitch, LOUPE_MM / pitch, LOUPE_MM / pitch, 0, 0, S, S);
      loupeLabel.textContent = `${LOUPE_MM} mm close-up · dots ${pitch} mm`;
    } else {
      g.strokeStyle = "#0000ff";
      g.lineWidth = Math.max(1, Laser.hairWidth(sheetOpts) * k);
      g.beginPath();
      for (const ln of cell.lines) {
        const pts = ln.pts;
        for (let i = 1; i < pts.length; i += 1) {
          const a = pts[i - 1];
          const b = pts[i];
          if (Math.max(a[1], b[1]) < y0 || Math.min(a[1], b[1]) > y0 + LOUPE_MM || Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x0 + LOUPE_MM) continue;
          g.moveTo((a[0] - x0) * k, (a[1] - y0) * k);
          g.lineTo((b[0] - x0) * k, (b[1] - y0) * k);
        }
      }
      g.stroke();
      loupeLabel.textContent = `${LOUPE_MM} mm close-up · lines ${cell.cellP.hatchMm} mm apart · stroke ${Laser.hairWidth(sheetOpts)} mm`;
    }
    loupe.hidden = false;
    placeLoupe();
  }

  function placeLoupe() {
    if (!loupeCell || loupe.hidden) return;
    const k = BASE * zoom;
    loupe.style.left = `${preview.offsetLeft + (loupeCell.inner.x + loupeCell.inner.w / 2) * k}px`;
    loupe.style.top = `${preview.offsetTop + (loupeCell.inner.y + loupeCell.inner.h / 2) * k}px`;
  }

  // Hover / focus on a setting drives the previews above.
  form.querySelectorAll("[data-key]").forEach((box) => {
    const key = box.dataset.key;
    const enter = () => {
      if (hoverKey === key) return;
      const prev = effectiveView();
      hoverKey = key;
      if (effectiveView() !== prev) refreshView();
      else drawViz();
    };
    const leave = () => {
      if (hoverKey !== key) return;
      const prev = effectiveView();
      hoverKey = null;
      if (effectiveView() !== prev) refreshView();
      else drawViz();
    };
    box.addEventListener("pointerenter", enter);
    box.addEventListener("pointerleave", () => {
      if (!box.contains(document.activeElement)) leave();
    });
    box.addEventListener("focusin", enter);
    box.addEventListener("focusout", (event) => {
      if (!box.contains(event.relatedTarget)) leave();
    });
  });

  document.querySelectorAll('input[name="view"]').forEach((r) =>
    r.addEventListener("change", () => {
      viewMode = r.value;
      document.body.className = `${document.body.className.replace(/\bview-\w+/g, "").trim()} view-${viewMode}`;
      splitPos.hidden = viewMode !== "split";
      refreshView();
    })
  );
  splitPos.addEventListener("input", () => layoutLayers());

  // ---------------------------------------------------------------- raster + build

  function rasterPhoto(slot, dest, p, pitch) {
    const src = rotatedFor(slot, p.rotate);
    const dw = Math.max(2, Math.round(dest.w / pitch));
    const dh = Math.max(2, Math.round(dest.h / pitch));
    const off = document.createElement("canvas");
    off.width = dw;
    off.height = dh;
    const c = off.getContext("2d", { willReadFrequently: true, alpha: false });
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.fillStyle = "#fff";
    c.fillRect(0, 0, dw, dh);
    drawPlaced(c, src, dest, pitch, p, p.crop, null, true);
    const img = c.getImageData(0, 0, dw, dh);
    const lut = Laser.toneLut(p);
    const d = img.data;
    const gray = new Float32Array(dw * dh);
    for (let i = 0, j = 0; i < gray.length; i += 1, j += 4) {
      gray[i] = lut[(0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2] + 0.5) | 0];
    }
    return { gray, dw, dh, dest, canvas: off };
  }

  /** Edge-reading pitch. Auto follows the photo's own pixel size in the window, within 0.025–0.04 mm. */
  function tracePitch(slot, dest, p) {
    const fixed = Number(p.traceRes);
    if (p.traceRes !== "auto" && Number.isFinite(fixed) && fixed > 0) return Math.min(0.1, Math.max(0.015, fixed));
    const swap = p.rotate === 90 || p.rotate === 270;
    const W = swap ? slot.pxH : slot.pxW;
    const H = swap ? slot.pxW : slot.pxH;
    const pl = Laser.placeImage(W, H, dest, p.place, p.tilt, p.crop);
    return Math.min(0.04, Math.max(0.025, Math.min(pl.sx, pl.sy)));
  }

  function cached(slot, key, make) {
    if (slot.cache.has(key)) return slot.cache.get(key);
    const v = make();
    slot.cache.set(key, v);
    if (slot.cache.size > CACHE_PER_SLOT) slot.cache.delete(slot.cache.keys().next().value);
    return v;
  }

  function traceLines(slot, inner, cellP, pitch) {
    const key = JSON.stringify(["trace", slot.ver, inner, cellP.crop, pick(cellP, PLACE_KEYS), pick(cellP, TONE_KEYS), pick(cellP, TRACE_KEYS), pitch]);
    return cached(slot, key, () => {
      const rast = rasterPhoto(slot, inner, cellP, pitch);
      return Laser.traceLineArt(rast.gray, rast.dw, rast.dh, {
        x: rast.dest.x,
        y: rast.dest.y,
        mmPerDot: pitch,
        detail: cellP.edgeDetail,
        smooth: cellP.lineSmooth,
        lineLengthMm: cellP.lineLengthMm,
        traceBlur: cellP.traceBlur,
        traceSimplify: cellP.traceSimplify,
        traceMinMm: cellP.traceMinMm,
      });
    });
  }

  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => rebuild(), 160);
  }

  /** Throttled rebuild for live drags. */
  function scheduleSoon() {
    if (soonTimer) return;
    soonTimer = window.setTimeout(() => {
      soonTimer = 0;
      rebuild();
    }, 50);
  }

  /** One 1-bit BMP for a sheet from the Image frames' dot grids, same origin as the SVG. */
  function packStamps(stamps, sheet) {
    if (!stamps.length) return null;
    const sheetPitch = stamps.reduce((m, st) => Math.min(m, st.mmPerDot || m), Infinity);
    const sw = Math.max(1, Math.round(sheet.w / sheetPitch));
    const sh = Math.max(1, Math.round(sheet.h / sheetPitch));
    const sheetBits = new Uint8Array(sw * sh);
    sheetBits.fill(255);
    for (const st of stamps) {
      const pitch = st.mmPerDot;
      for (let y = 0; y < st.h; y += 1) {
        for (let x = 0; x < st.w; x += 1) {
          const dx = Math.round((st.x + x * pitch) / sheetPitch);
          const dy = Math.round((st.y + y * pitch) / sheetPitch);
          if (dx < 0 || dy < 0 || dx >= sw || dy >= sh) continue;
          sheetBits[dy * sw + dx] = st.bits[y * st.w + x];
        }
      }
    }
    return Laser.packBmp1Bit(sheetBits, sw, sh, sheetPitch);
  }

  function rebuild() {
    if (rebuildBusy) {
      rebuildAgain = true;
      return;
    }
    rebuildBusy = true;
    rebuildAgain = false;
    const p = sheetParams();
    lastParams = p;
    if (window.Manual) Manual.update();
    previewKind = "job";
    hint();
    const n = p.slides;
    const t0 = performance.now();
    try {
      lastCells = [];
      if (!slots.length) {
        lastJob = Laser.vectorLayers(n, p.columns, p, []);
        lastJob.score = [];
        lastJob.previewLines = [];
        lastScore = [];
        lastBmp = null;
        drawPreview(lastJob, [], p);
        sheetInfo.textContent = `${lastJob.sheet.w.toFixed(0)} × ${lastJob.sheet.h.toFixed(0)} mm`;
        statusEl.textContent = "Empty sheet. Calibration and the interval test still download.";
        burnTotalEl.textContent = "—";
        frameGridIfChanged(p);
        refreshClips();
        drawStats();
        return;
      }
      const hair = Laser.hairWidth(p);
      const stamps = [];
      const score = [];
      const previewLines = [];
      lastBmp = null;
      const notes = [];
      const arts = new Set();
      let totalSec = 0;
      for (const s of slots) s.sec = 0;
      for (let i = 0; i < n; i += 1) {
        const slot = slotAt(i);
        if (!slot) continue;
        const cellP = p.cellLooks[i];
        const o = Laser.cellAt(i, n, p.columns, p);
        const fr = Laser.frameInCell(o.x, o.y, cellP);
        const base = [slot.ver, fr.inner, cellP.crop, pick(cellP, PLACE_KEYS)];
        const cell = { i, slotId: slot.id, origin: o, inner: fr.inner, cellP, art: "", lines: [], len: 0, sec: 0 };
        if (slot.kind === "svg") {
          arts.add("svg");
          cell.art = "svg";
          const key = JSON.stringify(["svg", ...base]);
          const got = cached(slot, key, () => Laser.svgScorePaths(slot.text, fr.inner, cellP));
          cell.lines = got.polylines;
          previewLines.push(...got.polylines);
          score.push(...Laser.polylinesToScore(got.polylines, hair));
          notes.push(got.polylines.length ? `${got.polylines.length} SVG strokes` : got.reason || "No strokes.");
        } else if (slot.kind === "gen") {
          arts.add("gen");
          cell.art = "gen";
          const gc = genCell(i, slot);
          const turned = cellP.rotate === 90 || cellP.rotate === 270;
          const W0 = turned ? fr.inner.h : fr.inner.w;
          const H0 = turned ? fr.inner.w : fr.inner.h;
          const local = Gen.render(slot.gen, gc.k, gc.n, W0, H0, genLayers, i + 1);
          const lines = Laser.placeStrokes(local, W0, H0, fr.inner, cellP);
          cell.lines = lines;
          cell.genSeed = local.seed;
          previewLines.push(...lines);
          score.push(...Laser.polylinesToScore(lines, hair));
          notes.push(lines.length ? "generated strokes" : "Generate draws nothing here.");
        } else if (slot.bitmap) {
          arts.add(cellP.art);
          cell.art = cellP.art;
          if (cellP.art === "trace") {
            const pitch = tracePitch(slot, fr.inner, cellP);
            const lines = traceLines(slot, fr.inner, cellP, pitch);
            cell.lines = lines;
            cell.pitch = pitch;
            previewLines.push(...lines);
            score.push(...Laser.polylinesToScore(lines, hair));
            notes.push(lines.length ? `${lines.length} strokes` : "No edges — raise Detail or Contrast.");
          } else if (cellP.art === "hatch") {
            // Raster pitch divides the interval exactly, so rows land on it.
            const hatchMm = Math.max(0.01, cellP.hatchMm);
            const pitch = hatchMm / Math.max(1, Math.ceil(hatchMm / 0.05));
            const key = JSON.stringify(["hatch", ...base, pick(cellP, TONE_KEYS), hatchMm]);
            const lines = cached(slot, key, () => {
              const rast = rasterPhoto(slot, fr.inner, cellP, pitch);
              return Laser.hatchLines(rast.gray, rast.dw, rast.dh, pitch, hatchMm, { x: rast.dest.x, y: rast.dest.y });
            });
            cell.lines = lines;
            previewLines.push(...lines);
            score.push(...Laser.polylinesToScore(lines, hair));
            notes.push(`${lines.length} hatch runs`);
          } else {
            const mm = Math.max(0.02, cellP.mmPerDot || 0.05);
            const key = JSON.stringify(["dither", ...base, pick(cellP, TONE_KEYS), mm, cellP.dither]);
            const st = cached(slot, key, () => {
              const rast = rasterPhoto(slot, fr.inner, cellP, mm);
              const bits = Laser.ditherGray(rast.gray, rast.dw, rast.dh, cellP.dither);
              rast.canvas.getContext("2d").putImageData(Laser.bitsToImageData(bits, rast.dw, rast.dh), 0, 0);
              let black = 0;
              let rows = 0;
              for (let y = 0; y < rast.dh; y += 1) {
                let any = false;
                for (let x = 0; x < rast.dw; x += 1) {
                  if (!bits[y * rast.dw + x]) {
                    black += 1;
                    any = true;
                  }
                }
                if (any) rows += 1;
              }
              return { canvas: rast.canvas, bits, w: rast.dw, h: rast.dh, dest: rast.dest, mmPerDot: mm, black: black / bits.length, rows };
            });
            cell.dither = st.canvas;
            cell.black = st.black;
            cell.rows = st.rows;
            cell.sec = (st.rows * fr.inner.w) / Math.max(0.1, sheetOpts.speedEngrave);
            cell.stamp = { bits: st.bits, x: st.dest.x, y: st.dest.y, w: st.w, h: st.h, mmPerDot: st.mmPerDot };
            stamps.push(cell.stamp);
            notes.push(`bitmap ${mm} mm`);
          }
        }
        if (SETS) {
          const tally = tallyLines(fr.frame, setCell(i).k + 1);
          cell.lines = cell.lines.concat(tally);
          previewLines.push(...tally);
          score.push(...Laser.polylinesToScore(tally, hair));
        }
        if (cell.art !== "dither") {
          const vt = vectorTime(cell.lines);
          cell.len = vt.len;
          cell.sec = vt.sec;
        }
        if (!cellP.scoreOnly) totalSec += CUT_LOOP_MM / Math.max(0.1, sheetOpts.speedCut);
        totalSec += cell.sec;
        if (!slot.sec) slot.sec = cell.sec;
        lastCells.push(cell);
      }
      lastJob = Laser.vectorLayers(n, p.columns, p, score);
      lastJob.score = score;
      lastScore = score;
      lastJob.previewLines = previewLines;
      lastBmp = packStamps(stamps, lastJob.sheet);
      drawPreview(lastJob, viewLayers(p), p);
      frameGridIfChanged(p);
      const ms = Math.round(performance.now() - t0);
      sheetInfo.textContent = `${lastJob.sheet.w.toFixed(0)} × ${lastJob.sheet.h.toFixed(0)} mm · ${ms} ms`;
      burnTotalEl.textContent = `≈ ${fmtTime(totalSec)}`;
      const what = arts.size > 1 ? "Mixed" : MODE_NAME[[...arts][0]] || "SVG";
      // Sets has 10 different counts per row, so it reports totals instead of each note.
      const said = SETS ? `${slots.length} row${slots.length === 1 ? "" : "s"} · ${n} slides` : [...new Set(notes)].join(" · ");
      if (!hoverKey) statusEl.textContent = `${what} · ${said}`;
      refreshClips();
      drawStats();
      drawViz();
      drawSetPicker();
    } catch (err) {
      statusEl.textContent = err.message || String(err);
    } finally {
      rebuildBusy = false;
      if (rebuildAgain) schedule();
    }
  }

  // ---------------------------------------------------------------- import

  async function slotFromFile(file, look) {
    const name = file.name || "file";
    const base = {
      id: nextId++,
      name,
      file,
      bytes: file.size || 0,
      look: { ...(look || templateLook()) },
      crop: { x: 0, y: 0, z: 1 },
      set: { depth: SET_DEPTH, x: 0, y: 0 },
      ver: 1,
      cache: new Map(),
      thumbCanvas: null,
      thumbKey: "",
      sec: 0,
    };
    if (/\.json$/i.test(name)) {
      // A saved Generate frame (.gen.json from the Generate panel).
      const data = JSON.parse(await file.text());
      if (!data || data.kind !== "aadisc-gen" || !data.spec || !data.spec.root) throw new Error("Not a Generate file.");
      if (data.layers && Array.isArray(data.layers.list)) {
        genLayers = { list: data.layers.list, roles: { ...Gen.ROLE_DEFAULTS, ...data.layers.roles } };
        store.set("aadisc.genLayers", genLayers);
      }
      const g = makeGenSlot(data.spec, name.replace(/\.gen\.json$|\.json$/i, ""), look);
      g.id = base.id;
      return g;
    }
    if (/\.svg$/i.test(name) || file.type === "image/svg+xml") {
      const text = await file.text();
      const url = svgUrl(text);
      const svgImg = new Image();
      svgImg.onload = () => {
        if (selected.has(base.id)) drawHeadThumb(slotById(base.id));
      };
      svgImg.src = url;
      return { ...base, kind: "svg", text, autoRotate: 0, thumbUrl: url, svgImg };
    }
    // Decode first; a file the browser cannot read (HEIC, RAW, PDF) throws here and is reported.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    // Portrait stills turn 90° on their own so they fill the landscape 36×24 window.
    const autoRotate = bitmap.height > bitmap.width ? 90 : 0;
    return { ...base, kind: "image", bitmap, pxW: bitmap.width, pxH: bitmap.height, autoRotate, thumbUrl: null };
  }

  async function addFiles(files, append, at) {
    const extra = [];
    const failed = [];
    for (const file of files) {
      try {
        extra.push(await slotFromFile(file));
      } catch {
        failed.push(file.name || "file");
      }
    }
    if (!extra.length) {
      if (failed.length) showToast(`Could not open ${failed.join(", ")}. Use PNG, JPG, WebP or SVG.`, false);
      return;
    }
    const prevCount = slots.length;
    const prevCopies = copiesValue();
    const wasEmpty = !append || prevCount === 0;
    const turned = extra.filter((s) => s.autoRotate).map((s) => s.name);
    if (!append) slots = extra;
    else if (Number.isInteger(at)) slots.splice(at, 0, ...extra);
    else slots = slots.concat(extra);
    if (wasEmpty) {
      pendingLook = null;
      selected = new Set([extra[0].id]);
      anchorId = extra[0].id;
    }
    followCount(prevCount, prevCopies, wasEmpty);
    renderClips();
    syncInspector();
    rebuild();
    const msgs = [];
    if (failed.length) msgs.push(`Could not open ${failed.join(", ")}.`);
    if (turned.length) msgs.push(`Portrait, turned 90°: ${turned.join(", ")}.`);
    if (msgs.length) showToast(msgs.join(" "), false);
  }

  fileInput.addEventListener("change", () => {
    if (fileInput.files.length) addFiles([...fileInput.files], true);
    fileInput.value = "";
  });

  // Files dragged over the window light up the tray; dropping on the tray or the sheet adds them.
  let dragDepth = 0;
  const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    dragDepth += 1;
    tray.classList.add("is-over");
  });
  window.addEventListener("dragleave", (event) => {
    if (!hasFiles(event)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) tray.classList.remove("is-over");
  });
  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => {
    event.preventDefault();
    dragDepth = 0;
    tray.classList.remove("is-over");
  });
  for (const el of [tray, viewport]) {
    el.addEventListener("drop", (event) => {
      const files = [...(event.dataTransfer?.files || [])];
      if (files.length) addFiles(files, true);
    });
  }

  // ---------------------------------------------------------------- form edits

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    rebuild();
  });

  function applyPreviewHair() {
    const n = Number(previewHairEl?.value);
    const mm = Number.isFinite(n) && n > 0 ? n : 0.01;
    preview.style.setProperty("--preview-hair-mm", String(mm));
  }

  form.addEventListener("input", (event) => {
    const t = event.target;
    if (applying) return;
    if (t.id === "previewHairMm") {
      applyPreviewHair();
      return;
    }
    if (Object.values(ACRYLIC_IDS).includes(t.id)) {
      readAcrylic();
      hint();
      refreshClips();
      drawSetPicker();
      schedule();
      return;
    }
    if (t.id === "slides" || t.id === "columns") {
      hint();
      refreshClips();
      schedule();
      return;
    }
    if (t.id === "cropZoom") {
      const z = Number(cropZoomEl.value);
      if (cropZoomEl.value === "" || !Number.isFinite(z) || z <= 0) return;
      if (SETS) {
        for (const s of selectedSlots()) s.set = { ...s.set, depth: Math.min(SET_DEPTH_MAX, Math.max(1, z / 100)) };
        drawSetPicker();
      }
      else for (const s of selectedSlots()) s.crop = { ...s.crop, z: Math.min(10, Math.max(0.2, z / 100)) };
      cropZoomEl.placeholder = "";
      schedule();
      return;
    }
    const key = keyForTarget(t);
    if (!key) return;
    const v = readField(key);
    if (v === undefined) return;
    if (SHEET_FIELDS[key]) {
      sheetOpts[key] = v;
      if (SPEED_KEYS.includes(key)) {
        const sp = {};
        for (const k of SPEED_KEYS) sp[k] = sheetOpts[k];
        store.set("aadisc.speeds", sp);
      }
    } else {
      const sel = selectedSlots();
      if (!sel.length) {
        pendingLook = { ...templateLook(), [key]: v };
      } else {
        for (const s of sel) s.look[key] = v;
        lastLook = { ...sel[0].look };
      }
      const f = ALL_FIELDS[key];
      if (f.t === "check") t.indeterminate = false;
      if (f.t === "select") $(f.id).querySelector("option[data-mixed]")?.remove();
      if (TONE_KEYS.includes(key)) drawHist();
      updateScope();
    }
    hint();
    schedule();
  });

  cropResetEl.addEventListener("click", () => {
    for (const s of selectedSlots()) {
      if (SETS) s.set = { depth: SET_DEPTH, x: 0, y: 0, n: setN(s) };
      else s.crop = { x: 0, y: 0, z: 1 };
    }
    syncInspector();
    refreshClips();
    schedule();
  });

  for (const id of TABS) $(`tab-${id}`).addEventListener("click", () => showTab(id));

  // Drag a label sideways to change its number. Shift for fine steps.
  let scrubbed = false;
  form.querySelectorAll("label[data-scrub]").forEach((label) => {
    const target = () => {
      const box = label.closest(".field, .mini");
      return box ? box.querySelector('input[type="number"]') : null;
    };
    let sc = null;
    label.addEventListener("pointerdown", (event) => {
      const el = target();
      if (!el || el.disabled || event.button !== 0) return;
      const start = el.value === "" ? Number(el.min) || 0 : Number(el.value);
      sc = { x: event.clientX, start, el, moved: false };
      scrubbed = false;
      label.setPointerCapture(event.pointerId);
    });
    label.addEventListener("pointermove", (event) => {
      if (!sc) return;
      const dx = event.clientX - sc.x;
      if (!sc.moved && Math.abs(dx) < 3) return;
      sc.moved = true;
      scrubbed = true;
      document.body.classList.add("is-scrubbing");
      const el = sc.el;
      const step = Number(el.step) || 0.01;
      const per = event.shiftKey ? step / 4 : step;
      let v = sc.start + Math.round(dx / 3) * per;
      if (el.min !== "") v = Math.max(Number(el.min), v);
      if (el.max !== "") v = Math.min(Number(el.max), v);
      const dec = (String(step).split(".")[1] || "").length + (event.shiftKey ? 1 : 0);
      el.value = v.toFixed(Math.min(4, dec));
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const end = () => {
      sc = null;
      document.body.classList.remove("is-scrubbing");
    };
    label.addEventListener("pointerup", end);
    label.addEventListener("pointercancel", end);
    label.addEventListener("click", (event) => {
      // A drag is not a click: do not move focus into the field.
      if (scrubbed) {
        event.preventDefault();
        scrubbed = false;
      }
    });
  });

  $("calib").addEventListener("click", () => {
    const p = { ...sheetParams(), showGuides: true, scoreOnly: false, sheetW: 0, sheetH: 0 };
    previewKind = "calib";
    lastJob = Laser.calibrationJob(p);
    lastScore = lastJob.score || [];
    lastBmp = null;
    drawPreview(lastJob, [], p);
    sheetInfo.textContent = `${lastJob.sheet.w.toFixed(0)} × ${lastJob.sheet.h.toFixed(0)} mm · calibration`;
    downloadText("slide_calibration.svg", lastJob.svg);
    statusEl.textContent = "Saved slide_calibration.svg";
  });
  $("matrix").addEventListener("click", () => {
    const p = { ...sheetParams(), slides: 6, columns: 3, showGuides: true, sheetW: 0, sheetH: 0 };
    previewKind = "matrix";
    lastJob = Laser.testMatrixJob(p);
    lastScore = lastJob.score || [];
    lastBmp = null;
    drawPreview(lastJob, [], p);
    sheetInfo.textContent = `${lastJob.sheet.w.toFixed(0)} × ${lastJob.sheet.h.toFixed(0)} mm · interval test`;
    downloadText("slide_test_matrix.svg", lastJob.svg);
    statusEl.textContent = "Saved slide_test_matrix.svg";
  });
  // ---------------------------------------------------------------- Sets: one sheet per row

  const fileBase = (name) => name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 40) || "frame";

  /** Row r of the Sets sheet as its own job, moved up to the top of a 10-slide sheet. */
  function rowJob(r) {
    const p = lastParams;
    const dy = r * (p.cell + p.rowGap);
    const st = setStarts();
    const n = st[r + 1] - st[r];
    const cells = lastCells.filter((c) => c.i >= st[r] && c.i < st[r + 1]);
    const lines = [];
    const stamps = [];
    for (const c of cells) {
      for (const ln of c.lines) lines.push({ ...ln, pts: ln.pts.map(([x, y]) => [x, y - dy]) });
      if (c.stamp) stamps.push({ ...c.stamp, y: c.stamp.y - dy });
    }
    const rp = { ...p, slides: n, columns: n, cellXY: null, cellLooks: p.cellLooks.slice(st[r], st[r + 1]) };
    const job = Laser.vectorLayers(n, n, rp, Laser.polylinesToScore(lines, Laser.hairWidth(p)));
    return {
      name: `row${String(r + 1).padStart(2, "0")}_${fileBase(slots[r].name)}`,
      svg: job.svg,
      bmp: packStamps(stamps, job.sheet),
      dxf: () => Laser.dxfFromCutsAndLines(n, n, rp, lines).dxf,
    };
  }

  /** Acrylic sheet s as its own job: the slides on it, moved up to the top, sheet-sized file. */
  function acrylicJob(s) {
    const p = lastParams;
    const fit = Laser.sheetFit(p);
    const dy = s * (fit.h + Laser.SHEET_SPACE);
    const first = s * fit.per;
    const count = Math.min(fit.per, p.slides - first);
    const cells = lastCells.filter((c) => c.i >= first && c.i < first + count);
    const lines = [];
    const stamps = [];
    for (const c of cells) {
      for (const ln of c.lines) lines.push({ ...ln, pts: ln.pts.map(([x, y]) => [x, y - dy]) });
      if (c.stamp) stamps.push({ ...c.stamp, y: c.stamp.y - dy });
    }
    const sp = { ...p, slides: count, cellLooks: p.cellLooks.slice(first, first + count) };
    const job = Laser.vectorLayers(count, p.columns, sp, Laser.polylinesToScore(lines, Laser.hairWidth(p)));
    const nums = `${String(first + 1).padStart(2, "0")}-${String(first + count).padStart(2, "0")}`;
    return {
      name: `sheet${String(s + 1).padStart(2, "0")}_slides${nums}`,
      svg: job.svg,
      bmp: packStamps(stamps, job.sheet),
      dxf: () => Laser.dxfFromCutsAndLines(count, p.columns, sp, lines).dxf,
    };
  }

  /** Jobs to save: one per acrylic sheet when a sheet size is set, else one per Sets row. */
  function splitJobs() {
    const fit = Laser.sheetFit(lastParams);
    if (fit) {
      if (!fit.per) return [];
      return Array.from({ length: Math.ceil(lastParams.slides / fit.per) }, (_, s) => acrylicJob(s));
    }
    return slots.map((_, r) => rowJob(r));
  }

  /** Save one file per sheet or row; spaced out so the browser does not drop downloads fired together. */
  function saveRows(kind) {
    rebuild();
    if (!slots.length) {
      statusEl.textContent = SETS ? "No rows yet." : "No frames yet.";
      return;
    }
    if (Laser.sheetFit(lastParams) && !Laser.sheetFit(lastParams).per) {
      statusEl.textContent = "The acrylic sheet is smaller than one holder.";
      return;
    }
    const files = [];
    splitJobs().forEach((j) => {
      if (kind === "svg") files.push([`${j.name}.svg`, new Blob([j.svg], { type: "application/octet-stream" })]);
      else if (kind === "bmp" && j.bmp) files.push([`${j.name}.bmp`, j.bmp]);
      else if (kind === "dxf") files.push([`${j.name}.dxf`, new Blob([j.dxf()], { type: "application/octet-stream" })]);
    });
    if (!files.length) {
      showToast("No bitmap yet. Set a row to Image mode first.", false);
      return;
    }
    files.forEach(([name, blob], i) => window.setTimeout(() => triggerSave(name, blob), i * 400));
    statusEl.textContent = `Saving ${files.length} file${files.length === 1 ? "" : "s"}: ${files.map((f) => f[0]).join(", ")}`;
  }

  $("dlSvg").addEventListener("click", () => {
    if (SETS || Laser.sheetFit(sheetParams())) return saveRows("svg");
    rebuild();
    if (!lastJob?.svg) {
      statusEl.textContent = "No SVG to download.";
      return;
    }
    downloadText("slides.svg", lastJob.svg);
    statusEl.textContent = `Saved slides.svg (${Math.round(lastJob.svg.length / 1024)} KB)`;
  });
  $("dlDxf").addEventListener("click", () => {
    if (SETS || Laser.sheetFit(sheetParams())) return saveRows("dxf");
    rebuild();
    const p = sheetParams();
    const dx = Laser.dxfFromCutsAndLines(p.slides, p.columns, p, lastJob?.previewLines || []);
    downloadText("slides.dxf", dx.dxf);
    statusEl.textContent = "Saved slides.dxf";
  });
  $("dlBmp").addEventListener("click", () => {
    if (SETS || Laser.sheetFit(sheetParams())) return saveRows("bmp");
    rebuild();
    if (!lastBmp) {
      showToast("No bitmap yet. Set a frame to Image mode first.", false);
      return;
    }
    triggerSave("engrave.bmp", lastBmp);
    statusEl.textContent = "Saved engrave.bmp";
  });

  // Help popover
  const helpBtn = $("helpBtn");
  const helpPop = $("helpPop");
  const setHelp = (open) => {
    helpPop.hidden = !open;
    helpBtn.setAttribute("aria-expanded", open ? "true" : "false");
  };
  helpBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    setHelp(helpPop.hidden);
  });
  document.addEventListener("click", (event) => {
    if (!helpPop.hidden && !helpPop.contains(event.target)) setHelp(false);
  });

  // ---------------------------------------------------------------- view + preview pointer

  $("zoomOut").addEventListener("click", () => setZoom(zoom / 1.25));
  $("zoomIn").addEventListener("click", () => setZoom(zoom * 1.25));
  $("zoomFit").addEventListener("click", () => zoomFit());
  $("zoomOne").addEventListener("click", () => setZoom(1));
  viewport.addEventListener("keydown", (event) => {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setZoom(zoom * 1.25);
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      setZoom(zoom / 1.25);
    } else if (event.key === "0") {
      event.preventDefault();
      zoomFit();
    }
  });

  function sheetPoint(clientX, clientY) {
    const svg = previewSvg();
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: ((clientX - r.left) / r.width) * sheetMm.w, y: ((clientY - r.top) / r.height) * sheetMm.h };
  }

  function slideHit(clientX, clientY) {
    if (previewKind !== "job" || !slots.length || !lastParams) return null;
    const pt = sheetPoint(clientX, clientY);
    if (!pt) return null;
    const p = lastParams;
    for (let i = 0; i < p.slides; i += 1) {
      const o = Laser.cellAt(i, p.slides, p.columns, p);
      if (pt.x < o.x || pt.y < o.y || pt.x > o.x + p.cell || pt.y > o.y + p.cell) continue;
      const fr = Laser.frameInCell(o.x, o.y, p.cellLooks[i]);
      const a = fr.aperture;
      const inWin = pt.x >= a.x && pt.x <= a.x + a.w && pt.y >= a.y && pt.y <= a.y + a.h;
      const slot = slotAt(i);
      if (!slot) return null;
      return { i, slot, inWin, pt, win: fr.inner };
    }
    return null;
  }

  const canCrop = (hit) => !!(hit && hit.inWin && selected.has(hit.slot.id));

  /** Sets: slide k shows picture point A + (s − A) / z at window offset s; that point becomes the zoom point. */
  function setPointFrom(drag, pt) {
    const w = drag.win;
    const sx = pt.x - (w.x + w.w * 0.5);
    const sy = pt.y - (w.y + w.h * 0.5);
    const z = setZoomAt(drag.slot, drag.k);
    const a = drag.a0;
    const hw = w.w * 0.5;
    const hh = w.h * 0.5;
    drag.slot.set = {
      ...drag.slot.set,
      x: Math.min(hw, Math.max(-hw, a.x + (sx - a.x) / z)),
      y: Math.min(hh, Math.max(-hh, a.y + (sy - a.y) / z)),
    };
    shareWithSelected(drag.slot, (t) => (t.set = { ...t.set, x: drag.slot.set.x, y: drag.slot.set.y }));
  }

  function ghostOn(slot) {
    window.clearTimeout(ghostTimer);
    if (slot.kind === "image") ghostId = slot.id;
  }

  function ghostOffSoon() {
    window.clearTimeout(ghostTimer);
    ghostTimer = window.setTimeout(() => {
      ghostId = null;
      refreshView();
    }, 700);
  }

  viewport.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const hit = slideHit(event.clientX, event.clientY);
      if (!SETS && canCrop(hit)) {
        const s = hit.slot;
        const z0 = s.crop.z || 1;
        const z1 = Math.min(10, Math.max(0.2, z0 * Math.exp(-event.deltaY * 0.0015)));
        const rx = hit.pt.x - (hit.win.x + hit.win.w * 0.5);
        const ry = hit.pt.y - (hit.win.y + hit.win.h * 0.5);
        s.crop = { x: rx - (rx - s.crop.x) * (z1 / z0), y: ry - (ry - s.crop.y) * (z1 / z0), z: z1 };
        shareWithSelected(s, (t) => (t.crop = { ...s.crop }));
        if (selected.size === 1) {
          cropZoomEl.value = String(Math.round(z1 * 100));
          cropZoomEl.placeholder = "";
        }
        ghostOn(s);
        scheduleSoon();
        ghostOffSoon();
        return;
      }
      setZoom(zoom * Math.exp(-event.deltaY * 0.002), event);
    },
    { passive: false }
  );

  preview.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    const hit = slideHit(event.clientX, event.clientY);
    preview.setPointerCapture(event.pointerId);
    if (canCrop(hit)) {
      cropDrag = { slot: hit.slot, x: hit.pt.x, y: hit.pt.y, cx: hit.slot.crop.x, cy: hit.slot.crop.y };
      if (SETS) {
        // The point under the pointer becomes the zoom point; mapping uses the zoom point from the press.
        cropDrag.k = setCell(hit.i).k;
        cropDrag.win = hit.win;
        cropDrag.a0 = { x: hit.slot.set.x, y: hit.slot.set.y };
        setPointFrom(cropDrag, hit.pt);
        scheduleSoon();
      }
      preview.classList.add("is-cropping");
      ghostOn(hit.slot);
      return;
    }
    pan = { x: event.clientX, y: event.clientY, sl: viewport.scrollLeft, st: viewport.scrollTop, moved: false };
    preview.classList.add("is-panning");
  });
  preview.addEventListener("pointermove", (event) => {
    if (cropDrag) {
      const pt = sheetPoint(event.clientX, event.clientY);
      if (!pt) return;
      if (SETS) {
        setPointFrom(cropDrag, pt);
        drawSetPicker();
      } else {
        cropDrag.slot.crop = { ...cropDrag.slot.crop, x: cropDrag.cx + (pt.x - cropDrag.x), y: cropDrag.cy + (pt.y - cropDrag.y) };
        shareWithSelected(cropDrag.slot, (t) => (t.crop = { ...cropDrag.slot.crop }));
      }
      scheduleSoon();
      return;
    }
    if (pan) {
      const dx = event.clientX - pan.x;
      const dy = event.clientY - pan.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) pan.moved = true;
      viewport.scrollLeft = pan.sl - dx;
      viewport.scrollTop = pan.st - dy;
      return;
    }
    preview.classList.toggle("can-crop", canCrop(slideHit(event.clientX, event.clientY)));
  });
  const endPointer = (event) => {
    if (cropDrag) {
      cropDrag = null;
      preview.classList.remove("is-cropping");
      ghostOffSoon();
      refreshClips();
      rebuild();
      return;
    }
    if (pan && !pan.moved && event && event.type === "pointerup") {
      const hit = slideHit(event.clientX, event.clientY);
      if (hit) clickSelect(hit.slot.id, event);
    }
    pan = null;
    preview.classList.remove("is-panning");
  };
  preview.addEventListener("pointerup", endPointer);
  preview.addEventListener("pointercancel", endPointer);

  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      layoutLayers();
      placeLoupe();
    }).observe(preview);
  }

  // ---------------------------------------------------------------- keyboard

  function keyTargets() {
    if (selected.size) return selectedSlots();
    const li = document.activeElement && document.activeElement.closest && document.activeElement.closest(".clip-item");
    const s = li ? slotById(Number(li.dataset.id)) : null;
    return s ? [s] : [];
  }

  document.addEventListener("keydown", (event) => {
    const t = event.target;
    const typing = t && t.closest && t.closest("input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea");
    const mod = event.ctrlKey || event.metaKey;
    const k = event.key;
    if (k === "Escape" && !helpPop.hidden) {
      setHelp(false);
      return;
    }
    if (mod && k.toLowerCase() === "z" && undoState && !typing) {
      event.preventDefault();
      undoRemove();
      return;
    }
    if (typing && k === "Escape") {
      // First Esc leaves the field; the next one acts on the selection.
      t.blur();
      return;
    }
    if (typing || event.altKey) return;
    if (mod && k.toLowerCase() === "a") {
      if (!slots.length) return;
      event.preventDefault();
      setSelection(slots.map((s) => s.id));
      return;
    }
    if (mod) return;
    if (k === "Escape" && selected.size > 1) {
      setSelection([anchorId != null && selected.has(anchorId) ? anchorId : [...selected][0]]);
      return;
    }
    const list = keyTargets();
    if (!list.length) return;
    if (k === "r") rotateFrames(list, 90);
    else if (k === "R") rotateFrames(list, -90);
    else if (k === "m" || k === "M") mirrorFrames(list);
    else if (k === "d" || k === "D") duplicateFrames(list);
    else if (k === "Delete") removeFrames(list);
    else if (k === "1" || k === "2" || k === "3") setMode(list, MODES[Number(k) - 1]);
    else return;
    event.preventDefault();
  });

  // ---------------------------------------------------------------- start

  // Mode chrome. The page reloads to switch, so SETS stays fixed for the session.
  $("sec-zoompoint").hidden = !SETS;
  const modeBtn = $("modeSwitch");
  modeBtn.textContent = SETS ? "Normal mode" : "Sets mode";
  modeBtn.addEventListener("click", () => {
    history.replaceState(null, "", SETS ? "#normal" : "#sets");
    location.reload();
  });
  if (SETS) {
    document.body.classList.add("mode-sets");
    document.querySelector(".chrome .eyebrow").textContent = "SM-80 / Sets";
    const zl = document.querySelector('label[for="cropZoom"]');
    zl.textContent = "Last slide";
    zl.title = "Zoom on the last slide of the set, in %. The slides step evenly from 100%. Drag on a selected slide to set the zoom point.";
    cropZoomEl.min = "100";
    cropZoomEl.max = String(SET_DEPTH_MAX * 100);
    cropZoomEl.step = "50";
    cropResetEl.title = "Centre and 10×";
    for (const id of ["dlSvg", "dlBmp", "dlDxf"]) $(id).title = "One file per row, or per acrylic sheet when a sheet size is set";
  }

  applyPreviewHair();
  buildGenMenu();
  $("genCount").value = SETS ? "8" : "1";
  if (window.Manual) {
    Manual.mount({
      slots: () => slots,
      total: copiesValue,
      slotAt,
      selectedIds: () => [...selected],
      select: setSelection,
      addFiles,
      onTheme: () => {
        drawHist();
        drawStats();
        drawSetPicker();
      },
    });
  }
  GenUI.mount($("sec-gen"), {
    genSlot: () => selectedSlots().find((s) => s.kind === "gen") || null,
    genSlots: () => selectedSlots().filter((s) => s.kind === "gen"),
    changed(s) {
      s.ver = (s.ver || 0) + 1;
      genThumbSoon(s);
      updateScope();
      schedule();
    },
    slides(s) {
      const win = genWindow(s);
      const si = indexOfId(s.id);
      return { n: Math.max(1, slideCount(si)), w: win.w, h: win.h, sets: SETS, carousel: (k) => genCarousel(s, k) };
    },
    layers: () => genLayers,
    setLayers(L) {
      genLayers = L;
      store.set("aadisc.genLayers", L);
      for (const s of slots) if (s.kind === "gen") genThumb(s);
      refreshClips();
      schedule();
    },
    download: (name, text) => downloadText(name, text),
  });
  showTab("slide");
  renderClips();
  syncInspector();
  hint();
  rebuild();

  window.__aadiscTestAddFiles = addFiles;
  window.__aadiscTestAddGen = addGenFrames;
  window.__aadiscTestState = () => ({
    selected: [...selected],
    template: templateLook(),
    savedDefault,
    sheet: { ...sheetOpts },
    slots: slots.map((s) => ({ id: s.id, name: s.name, kind: s.kind, look: { ...s.look }, crop: { ...s.crop }, set: { ...s.set }, autoRotate: s.autoRotate, sec: s.sec, gen: s.gen ? JSON.parse(JSON.stringify(s.gen)) : undefined })),
    genLayers: JSON.parse(JSON.stringify(genLayers)),
    cells: lastCells.map((c) => ({ i: c.i, slotId: c.slotId, art: c.art, lines: c.lines.length, colors: [...new Set(c.lines.map((l) => l.color || Laser.SCORE))], genSeed: c.genSeed })),
  });
})();
