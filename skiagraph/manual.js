/*
 * Skiagraph: the side panel (carousel dial, add stills, generate) and the light / dark switch.
 * app.js calls Manual.mount(host) once and Manual.update() whenever frames, selection or copies change.
 */
(function () {
  "use strict";

  const CAROUSEL = 80;
  const NS = "http://www.w3.org/2000/svg";
  const C = 140; // dial centre in its 280 × 280 viewBox
  const R_OUT = 130;
  const R_IN = 108;
  const R_HIT = 92;

  let host = null;
  let dial = null;
  let ticks = [];
  let hits = [];
  let labelsG = null;
  let centreBig = null;
  let centreSmall = null;
  let last = "";

  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v == null ? fallback : v;
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, value);
      } catch (e) {
        /* private window: the setting lasts for this visit only */
      }
    },
  };

  const pad = (n) => String(n).padStart(2, "0");

  function fmtLoop(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec - m * 60);
    return `${pad(m)} min ${pad(s)} s`;
  }

  function el(name, attrs) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function polar(i, r) {
    const a = (i / CAROUSEL) * Math.PI * 2 - Math.PI / 2;
    return [C + Math.cos(a) * r, C + Math.sin(a) * r];
  }

  // ---------------------------------------------------------------- theme

  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    store.set("skiagraph.theme", t);
    const b = document.getElementById("themeBtn");
    if (b) {
      b.textContent = t === "dark" ? "Light" : "Dark";
      b.setAttribute("aria-label", t === "dark" ? "Switch to light paper" : "Switch to dark");
    }
    if (host && host.onTheme) host.onTheme();
  }

  // ---------------------------------------------------------------- dial

  function buildDial(box) {
    dial = el("svg", { viewBox: "0 0 280 280", class: "car-dial", role: "img" });
    dial.append(
      el("circle", { cx: C, cy: C, r: R_OUT + 4, class: "car-ring" }),
      el("circle", { cx: C, cy: C, r: R_IN - 6, class: "car-ring car-ring-dash" }),
      el("circle", { cx: C, cy: C, r: 46, class: "car-ring" })
    );
    labelsG = el("g", { class: "car-labels", "aria-hidden": "true" });
    const tickG = el("g", { "aria-hidden": "true" });
    const hitG = el("g", { class: "car-hits" });
    for (let i = 0; i < CAROUSEL; i += 1) {
      const [x1, y1] = polar(i, R_IN);
      const [x2, y2] = polar(i, R_OUT);
      const t = el("line", { x1, y1, x2, y2, class: "car-tick" });
      const [hx1, hy1] = polar(i, R_HIT);
      const [hx2, hy2] = polar(i, R_OUT + 6);
      const h = el("line", { x1: hx1, y1: hy1, x2: hx2, y2: hy2, class: "car-hit" });
      const title = el("title", {});
      h.appendChild(title);
      h.addEventListener("click", (event) => {
        const s = host.slotAt(i);
        if (!s) return;
        const ids = event.shiftKey || event.ctrlKey || event.metaKey ? [...new Set([...host.selectedIds(), s.id])] : [s.id];
        host.select(ids);
      });
      tickG.appendChild(t);
      hitG.appendChild(h);
      ticks.push(t);
      hits.push(h);
    }
    centreBig = el("text", { x: C, y: C + 4, class: "car-big", "text-anchor": "middle" });
    centreSmall = el("text", { x: C, y: C + 22, class: "car-small", "text-anchor": "middle" });
    dial.append(tickG, labelsG, centreBig, centreSmall, hitG);
    box.appendChild(dial);
  }

  function roman(n) {
    const map = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
    let out = "";
    for (const [v, s] of map) while (n >= v) {
      out += s;
      n -= v;
    }
    return out;
  }

  function update() {
    if (!host || !dial) return;
    const slots = host.slots();
    const total = slots.length ? host.total() : 0;
    const sel = new Set(host.selectedIds());
    const used = Math.min(total, CAROUSEL);
    const owner = [];
    for (let i = 0; i < used; i += 1) owner.push(host.slotAt(i));
    const key = JSON.stringify([total, [...sel], owner.map((s) => s && s.id), slots.map((s) => s.name)]);
    if (key === last) return;
    last = key;

    // Each frame's run of slots; frames alternate weight so neighbouring runs read apart.
    const order = new Map(slots.map((s, i) => [s.id, i]));
    const runs = [];
    for (let i = 0; i < CAROUSEL; i += 1) {
      const s = owner[i] || null;
      const t = ticks[i];
      const h = hits[i];
      const fi = s ? order.get(s.id) : -1;
      t.setAttribute("class", "car-tick" + (s ? (fi % 2 ? " is-b" : " is-a") : " is-empty") + (s && sel.has(s.id) ? " is-sel" : ""));
      h.firstChild.textContent = s ? `Slot ${pad(i + 1)} · ${s.name}` : `Slot ${pad(i + 1)} · empty`;
      h.style.cursor = s ? "pointer" : "default";
      if (s) {
        const r = runs[runs.length - 1];
        if (r && r.id === s.id && r.end === i - 1) r.end = i;
        else runs.push({ id: s.id, fi, start: i, end: i });
      }
    }
    labelsG.replaceChildren();
    for (const r of runs) {
      if (r.end - r.start < 2 && runs.length > 12) continue;
      const [x, y] = polar((r.start + r.end + 1) / 2, R_IN - 18);
      const t = el("text", { x, y, class: "car-label" + (sel.has(r.id) ? " is-sel" : ""), "text-anchor": "middle", "dominant-baseline": "middle" });
      t.textContent = roman(r.fi + 1) || String(r.fi + 1);
      labelsG.appendChild(t);
    }

    const selRuns = runs.filter((r) => sel.has(r.id));
    if (selRuns.length === 1) {
      const r = selRuns[0];
      centreBig.textContent = r.start === r.end ? pad(r.start + 1) : `${pad(r.start + 1)}–${pad(r.end + 1)}`;
      centreSmall.textContent = "OF 80";
    } else {
      centreBig.textContent = String(used);
      centreSmall.textContent = "SLOTS USED";
    }
    dial.setAttribute("aria-label", `Carousel: ${used} of 80 slots used by ${slots.length} frame${slots.length === 1 ? "" : "s"}.`);
    specs(total, used, slots.length);
  }

  function specs(total, used, frames) {
    const dwell = Number(document.getElementById("carDwell").value) || 5;
    const set = (id, v) => {
      const e = document.getElementById(id);
      if (e) e.textContent = v;
    };
    set("carFrames", String(frames));
    set("carUsed", `${used} / 80`);
    set("carEmpty", total > CAROUSEL ? `${total - CAROUSEL} over` : String(CAROUSEL - used));
    set("carLoop", used ? fmtLoop(used * dwell) : "—");
    const over = document.getElementById("carEmptyRow");
    if (over) over.classList.toggle("is-over", total > CAROUSEL);
    const k = document.getElementById("carEmptyK");
    if (k) k.textContent = total > CAROUSEL ? "Will not fit" : "Empty slots";
  }

  // ---------------------------------------------------------------- add stills drop zone

  function wireDrop(zone) {
    zone.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        document.getElementById("file").click();
      }
    });
    zone.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "copy";
      zone.classList.add("is-over");
    });
    zone.addEventListener("dragleave", () => zone.classList.remove("is-over"));
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.remove("is-over");
      const files = [...(event.dataTransfer?.files || [])];
      if (files.length) host.addFiles(files, true);
    });
  }

  // ---------------------------------------------------------------- mount

  function mount(h) {
    host = h;
    const box = document.getElementById("carDialBox");
    if (box) buildDial(box);
    const dwell = document.getElementById("carDwell");
    if (dwell) {
      dwell.value = store.get("skiagraph.dwell", "5");
      dwell.addEventListener("input", () => {
        store.set("skiagraph.dwell", dwell.value);
        last = "";
        update();
      });
    }
    const zone = document.getElementById("sideDrop");
    if (zone) wireDrop(zone);
    const themeBtn = document.getElementById("themeBtn");
    if (themeBtn) {
      themeBtn.addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
      setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
    }
    update();
  }

  window.Manual = { mount, update };
})();
