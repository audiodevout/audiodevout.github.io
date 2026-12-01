/**
 * Generate panel: presets, seed, sequencing, the module stack editor (controls built from each
 * module's params), a strip of every slide in the set, colour layers and laser checks.
 * The app hands it a host object; the panel only edits slot.gen and the shared layer table.
 */
(function (global) {
  "use strict";
  const G = global.Gen;

  let host = null;
  let root = null;
  let els = {};
  let slotId = null;
  let focusK = 0;
  let open = new Set();
  let stripTimer = 0;

  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "html") el.innerHTML = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  };

  const slot = () => (host ? host.genSlot() : null);
  const spec = () => (slot() ? slot().gen : null);
  /** Every selected Generate frame; the panel shows the first and edits all of them. */
  const slots = () => {
    const s = slot();
    if (!s) return [];
    const all = host.genSlots ? host.genSlots() : [s];
    return all.includes(s) ? all : [s, ...all];
  };
  const others = () => slots().filter((o) => o !== slot());

  function changed(structure) {
    const s = slot();
    if (!s) return;
    for (const o of slots()) host.changed(o);
    if (structure) drawTree();
    scheduleStrip();
  }

  // ---------------------------------------------------------------- tree helpers

  function walk(n, fn, parent) {
    fn(n, parent);
    for (const c of n.children || []) walk(c, fn, n);
  }
  function parentOf(target, root = spec().root) {
    let found = null;
    walk(root, (n, p) => {
      if (n === target) found = p;
    });
    return found;
  }
  /** Child indexes from the root down to target. */
  function pathOf(target) {
    let found = null;
    const rec = (n, path) => {
      if (n === target) found = path;
      (n.children || []).forEach((c, i) => found || rec(c, [...path, i]));
    };
    rec(spec().root, []);
    return found;
  }
  /** The node at the same place in another frame, or its only module of that type. */
  function matchIn(sp, path, type) {
    let n = sp.root;
    for (const i of path) n = n && n.children ? n.children[i] : null;
    if (n && n.type === type) return n;
    const same = [];
    walk(sp.root, (x) => x.type === type && same.push(x));
    return same.length === 1 ? same[0] : null;
  }
  /** Run fn on node, then on the matching node of every other selected Generate frame. */
  function eachNode(node, fn) {
    const path = pathOf(node);
    const targets = path ? others().map((o) => [matchIn(o.gen, path, node.type), o.gen]) : [];
    fn(node, spec());
    for (const [m, sp] of targets) if (m) fn(m, sp);
  }
  function eachSpec(fn) {
    for (const o of slots()) fn(o.gen, o);
  }

  function cloneNode(n) {
    const c = JSON.parse(JSON.stringify(n));
    walk(c, (x) => {
      x.id = G.newId();
    });
    return c;
  }

  function moduleOptions(select, placeholder) {
    select.append(h("option", { value: "", text: placeholder }));
    for (const g of G.GROUPS) {
      const mods = [...G.modules.values()].filter((m) => m.group === g && m.id !== "stack");
      if (!mods.length) continue;
      const og = h("optgroup", { label: g });
      for (const m of mods) og.append(h("option", { value: m.id, text: m.name }));
      select.append(og);
    }
    if (G.modules.has("stack")) select.lastChild.append(h("option", { value: "stack", text: "Stack" }));
  }

  function layerOptions(select, value) {
    select.append(h("option", { value: "auto", text: "By role" }));
    for (const L of host.layers().list) select.append(h("option", { value: L.id, text: L.name }));
    select.value = value || "auto";
  }

  // ---------------------------------------------------------------- param controls

  function paramRow(node, p) {
    const id = `g-${node.id}-${p.key}`;
    const val = node.params[p.key] ?? p.def;
    const row = h("div", { class: `gen-param gen-${p.type}`, title: p.hint || null });
    const label = h("label", { for: id, text: p.label });
    if (p.type === "bool") {
      const cb = h("input", { id, type: "checkbox" });
      cb.checked = !!val;
      cb.addEventListener("change", () => {
        eachNode(node, (x) => (x.params[p.key] = cb.checked));
        changed(false);
      });
      row.append(h("label", { class: "toggle", for: id }, cb, ` ${p.label}`));
      return row;
    }
    if (p.type === "select") {
      const sel = h("select", { id });
      for (const [v, t] of p.options) sel.append(h("option", { value: v, text: t }));
      sel.value = val;
      sel.addEventListener("change", () => {
        eachNode(node, (x) => (x.params[p.key] = sel.value));
        changed(false);
      });
      row.append(label, sel);
      return row;
    }
    if (p.type === "text" || p.type === "textarea") {
      const inp = p.type === "textarea" ? h("textarea", { id, rows: 3, spellcheck: "false" }) : h("input", { id, type: "text", spellcheck: "false" });
      inp.value = val ?? "";
      inp.addEventListener("input", () => {
        eachNode(node, (x) => (x.params[p.key] = inp.value));
        changed(false);
      });
      row.append(label, inp);
      return row;
    }
    // num / int: slider, number, sweep toggle, and a "to" value while sweeping.
    const step = p.type === "int" ? 1 : p.step || 0.01;
    const range = h("input", { type: "range", min: p.min, max: p.max, step, "aria-label": `${p.label} slider` });
    const num = h("input", { id, type: "number", min: p.min, max: p.max, step, inputmode: "decimal" });
    range.value = num.value = val;
    const sweepBtn = h("button", { type: "button", class: "ghost small gen-sweep", title: "Sweep: change this value across the slides of the set", "aria-pressed": "false", text: "→" });
    const to = h("input", { type: "number", min: p.min, max: p.max, step, class: "gen-to", "aria-label": `${p.label} on the last slide` });
    const sweepRow = h("div", { class: "gen-sweep-row" }, h("span", { text: "last slide" }), to);
    const setSweep = (on) => {
      sweepBtn.setAttribute("aria-pressed", on ? "true" : "false");
      sweepRow.hidden = !on;
      row.classList.toggle("is-swept", on);
    };
    const cur = node.sweep && node.sweep[p.key];
    to.value = cur != null ? cur : val;
    setSweep(cur != null);
    const write = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return;
      eachNode(node, (x) => (x.params[p.key] = p.type === "int" ? Math.round(n) : n));
      changed(false);
    };
    range.addEventListener("input", () => {
      num.value = range.value;
      write(range.value);
    });
    num.addEventListener("input", () => {
      range.value = num.value;
      write(num.value);
    });
    sweepBtn.addEventListener("click", () => {
      const on = !(node.sweep && node.sweep[p.key] != null);
      eachNode(node, (x) => {
        x.sweep = x.sweep || {};
        if (on) x.sweep[p.key] = Number(to.value);
        else delete x.sweep[p.key];
      });
      setSweep(on);
      changed(false);
    });
    to.addEventListener("input", () => {
      const n = Number(to.value);
      if (!Number.isFinite(n)) return;
      eachNode(node, (x) => {
        x.sweep = x.sweep || {};
        x.sweep[p.key] = p.type === "int" ? Math.round(n) : n;
      });
      changed(false);
    });
    row.append(label, range, num, sweepBtn);
    if (p.unit) num.title = p.unit;
    row.append(sweepRow);
    return row;
  }

  // ---------------------------------------------------------------- module tree

  function nodeView(node, depth) {
    const m = G.modules.get(node.type);
    const isOpen = open.has(node.id);
    const li = h("li", { class: `gen-node${m && m.container ? " is-container" : ""}${node.on === false ? " is-off" : ""}`, "data-id": node.id });
    const tog = h("button", { type: "button", class: "ghost icon gen-open", "aria-expanded": isOpen ? "true" : "false", "aria-label": `${isOpen ? "Hide" : "Show"} settings for ${m ? m.name : node.type}` });
    tog.innerHTML = '<svg><use href="#i-chev"/></svg>';
    tog.addEventListener("click", () => {
      if (open.has(node.id)) open.delete(node.id);
      else open.add(node.id);
      drawTree();
    });
    const on = h("input", { type: "checkbox", "aria-label": "On" });
    on.checked = node.on !== false;
    on.addEventListener("change", () => {
      eachNode(node, (x) => (x.on = on.checked));
      li.classList.toggle("is-off", !on.checked);
      changed(false);
    });
    const layer = h("select", { class: "gen-layer", "aria-label": "Layer", title: "Colour layer for this module. By role keeps each kind of line on its own layer." });
    layerOptions(layer, node.layer);
    layer.addEventListener("change", () => {
      eachNode(node, (x) => (x.layer = layer.value));
      changed(false);
    });
    const btn = (label, text, fn) => h("button", { type: "button", class: "ghost small gen-act", title: label, "aria-label": label, text, onclick: fn });
    const move = (d) => {
      eachNode(node, (x, sp) => {
        const p = parentOf(x, sp.root);
        if (!p) return;
        const i = p.children.indexOf(x);
        const j = i + d;
        if (j < 0 || j >= p.children.length) return;
        p.children.splice(i, 1);
        p.children.splice(j, 0, x);
      });
      changed(true);
    };
    const head = h(
      "div",
      { class: "gen-head" },
      tog,
      on,
      h("span", { class: "gen-name", text: m ? m.name : `${node.type} (missing)` }),
      layer,
      btn("Move up", "↑", () => move(-1)),
      btn("Move down", "↓", () => move(1)),
      btn("Duplicate", "⧉", () => {
        eachNode(node, (x, sp) => {
          const p = parentOf(x, sp.root);
          const c = cloneNode(x);
          p.children.splice(p.children.indexOf(x) + 1, 0, c);
          if (x === node) open.add(c.id);
        });
        changed(true);
      }),
      btn("Remove", "✕", () => {
        eachNode(node, (x, sp) => {
          const p = parentOf(x, sp.root);
          p.children.splice(p.children.indexOf(x), 1);
        });
        changed(true);
      })
    );
    li.append(head);
    if (isOpen && m) {
      const body = h("div", { class: "gen-body" });
      if (m.about) body.append(h("p", { class: "gen-about", text: m.about }));
      for (const p of m.params) body.append(paramRow(node, p));
      li.append(body);
    }
    if (m && m.container) {
      const ul = h("ul", { class: "gen-kids" });
      for (const c of node.children || []) ul.append(nodeView(c, depth + 1));
      const add = h("select", { class: "gen-add-inside", "aria-label": `Add a module inside ${m.name}` });
      moduleOptions(add, `+ Add inside ${m.name}`);
      add.addEventListener("change", () => {
        if (!add.value) return;
        const type = add.value;
        eachNode(node, (x) => {
          const c = G.node(type);
          x.children = x.children || [];
          x.children.push(c);
          if (x === node) open.add(c.id);
        });
        changed(true);
      });
      ul.append(h("li", { class: "gen-add-row" }, add));
      li.append(ul);
    }
    return li;
  }

  function drawTree() {
    const sp = spec();
    els.tree.replaceChildren();
    if (!sp) return;
    for (const c of sp.root.children || []) els.tree.append(nodeView(c, 0));
    if (!(sp.root.children || []).length) els.tree.append(h("li", { class: "gen-empty", text: "No modules yet. Add one below, or load a preset." }));
  }

  // ---------------------------------------------------------------- slides strip + checks

  function scheduleStrip() {
    window.clearTimeout(stripTimer);
    stripTimer = window.setTimeout(drawStrip, 120);
  }

  function drawStrip() {
    const s = slot();
    if (!s) return;
    const info = host.slides(s);
    const n = Math.max(1, info.n);
    if (focusK >= n) focusK = 0;
    const L = host.layers();
    const show = Math.min(n, 80);
    const frag = [];
    for (let k = 0; k < show; k += 1) {
      const strokes = G.render(s.gen, k, n, info.w, info.h, L, info.carousel(k));
      const b = h("button", { type: "button", class: `gen-slide${k === focusK ? " is-focus" : ""}`, title: `Slide ${k + 1} of ${n}`, "aria-label": `Slide ${k + 1} of ${n}` });
      b.innerHTML = G.toSvg(strokes, info.w, info.h, { px: 84, stroke: 0.14, bg: "#efece6" }) + `<span>${k + 1}</span>`;
      b.addEventListener("click", () => {
        focusK = k;
        drawStrip();
      });
      frag.push(b);
    }
    els.strip.replaceChildren(...frag);
    els.stripNote.textContent = n > show ? `Showing ${show} of ${n} slides.` : `${n} slide${n === 1 ? "" : "s"} in this ${info.sets ? "set" : "frame's copies"}. Click one for its checks.`;
    drawChecks(G.render(s.gen, focusK, n, info.w, info.h, L, info.carousel(focusK)), info, n);
  }

  function drawChecks(strokes, info, n) {
    const st = G.stats(strokes, info.w, info.h, 0.1);
    const L = host.layers();
    const byId = new Map(st.layers.map((l) => [l.layer, l]));
    els.layers.replaceChildren();
    for (const layer of L.list) {
      const s = byId.get(layer.id);
      const color = h("input", { type: "color", value: layer.color, "aria-label": `${layer.name} colour`, disabled: layer.fixed ? true : null, title: layer.fixed ? "Fixed: this colour is the app's score or cut layer" : "Stroke colour. LightBurn and LaserWork pick the layer from it." });
      color.addEventListener("change", () => {
        layer.color = color.value.toUpperCase();
        host.setLayers(L);
        scheduleStrip();
      });
      const name = h("input", { type: "text", value: layer.name, "aria-label": "Layer name", disabled: layer.fixed ? true : null });
      name.addEventListener("change", () => {
        layer.name = name.value || layer.name;
        host.setLayers(L);
        drawTree();
        drawRoles();
      });
      const on = h("input", { type: "checkbox", "aria-label": `${layer.name} on` });
      on.checked = layer.on !== false;
      on.addEventListener("change", () => {
        layer.on = on.checked;
        host.setLayers(L);
        scheduleStrip();
      });
      els.layers.append(
        h(
          "li",
          { class: "gen-layer-row" },
          on,
          color,
          name,
          h("span", { class: "gen-num", text: s ? `${s.count}` : "–", title: "Strokes on this slide" }),
          h("span", { class: "gen-num", text: s ? `${Math.round(s.len)} mm` : "", title: "Line length on this slide" }),
          h("span", { class: "gen-num", text: s ? `${((100 * s.cells) / Math.max(1, Math.ceil(info.w / 0.1) * Math.ceil(info.h / 0.1))).toFixed(1)}%` : "", title: "Share of the window this layer burns (0.1 mm kerf)" })
        )
      );
    }
    const warn = [];
    if (st.coverage > 0.45) warn.push("Over 45% of the window burns: the image will read as mostly yellow light.");
    if (st.crowded > 0.25) warn.push(`${Math.round(st.crowded * 100)}% of the burn is lines touching other lines; they will merge. Widen spacing or thin a layer.`);
    if (!strokes.length) warn.push("This slide draws nothing.");
    els.checks.textContent = `Slide ${focusK + 1}/${n}: ${st.count} strokes · ${Math.round(st.len)} mm · burns ${(st.coverage * 100).toFixed(1)}% of the window · seed ${strokes.seed}`;
    els.warn.textContent = warn.join(" ");
    els.warn.hidden = !warn.length;
  }

  function drawRoles() {
    const L = host.layers();
    els.roles.replaceChildren();
    for (const [role, label] of G.ROLES) {
      const sel = h("select", { "aria-label": `Layer for ${label}` });
      for (const layer of L.list) sel.append(h("option", { value: layer.id, text: layer.name }));
      sel.value = L.roles[role] || "L1";
      sel.addEventListener("change", () => {
        L.roles[role] = sel.value;
        host.setLayers(L);
        scheduleStrip();
      });
      els.roles.append(h("div", { class: "gen-param gen-select" }, h("label", { text: label }), sel));
    }
  }

  // ---------------------------------------------------------------- top controls

  function syncTop() {
    const sp = spec();
    if (!sp) return;
    els.seed.value = sp.seed;
    els.mode.value = sp.seq.mode || "new";
    els.drift.value = sp.seq.drift ?? 0.15;
    els.motion.value = sp.seq.motion ?? 1;
    els.ease.value = sp.seq.ease || "linear";
    els.driftRow.hidden = els.mode.value !== "drift";
  }

  function build() {
    const presetSel = h("select", { "aria-label": "Load a preset", title: "Replaces this frame's modules" });
    presetSel.append(h("option", { value: "", text: "Load a preset" }));
    const groups = [...new Set(G.PRESETS.map((p) => p.group))];
    for (const g of groups) {
      const og = h("optgroup", { label: g });
      for (const p of G.PRESETS.filter((q) => q.group === g)) og.append(h("option", { value: p.id, text: p.name }));
      presetSel.append(og);
    }
    presetSel.addEventListener("change", () => {
      const s = slot();
      if (!s || !presetSel.value) return;
      for (const o of slots()) {
        const fresh = G.preset(presetSel.value);
        fresh.seed = o.gen.seed;
        o.gen = fresh;
      }
      walk(s.gen.root, (n) => open.add(n.id));
      presetSel.value = "";
      syncTop();
      changed(true);
    });
    els.seed = h("input", { id: "genSeed", type: "number", min: 1, max: 999999, step: 1, inputmode: "numeric" });
    els.seed.addEventListener("input", () => {
      const v = Math.floor(Number(els.seed.value));
      if (!Number.isFinite(v)) return;
      eachSpec((sp) => (sp.seed = v));
      changed(false);
    });
    const dice = h("button", { type: "button", class: "ghost small", title: "New random seed", text: "Reroll" });
    dice.addEventListener("click", () => {
      eachSpec((sp) => (sp.seed = Math.floor(Math.random() * 99999) + 1));
      els.seed.value = spec().seed;
      changed(false);
    });
    const save = h("button", { type: "button", class: "ghost small", title: "Save these modules and settings as a .gen.json file. Drop it on the tray to load it again.", text: "Save" });
    save.addEventListener("click", () => {
      const s = slot();
      if (!s) return;
      host.download(`${(s.name || "generate").replace(/\.gen\.json$/i, "").replace(/[^\w-]+/g, "_")}.gen.json`, JSON.stringify({ kind: "aadisc-gen", version: 1, spec: s.gen, layers: host.layers() }, null, 1));
    });
    els.mode = h("select", { id: "genMode" });
    for (const [v, t] of G.SEQ_MODES) els.mode.append(h("option", { value: v, text: t }));
    els.mode.addEventListener("change", () => {
      eachSpec((sp) => (sp.seq.mode = els.mode.value));
      els.driftRow.hidden = els.mode.value !== "drift";
      changed(false);
    });
    els.drift = h("input", { type: "number", min: 0, max: 1, step: 0.01, "aria-label": "Drift amount" });
    els.drift.addEventListener("input", () => {
      eachSpec((sp) => (sp.seq.drift = Math.max(0, Math.min(1, Number(els.drift.value) || 0))));
      changed(false);
    });
    els.motion = h("input", { id: "genMotion", type: "number", min: 0, max: 20, step: 0.05, title: "How far time-based modules (orbits, waves, attractors, flow) move from the first slide to the last. 0 = still." });
    els.motion.addEventListener("input", () => {
      eachSpec((sp) => (sp.seq.motion = Math.max(0, Number(els.motion.value) || 0)));
      changed(false);
    });
    els.ease = h("select", { id: "genEase", title: "How sweeps move across the slides" });
    for (const [v, t] of [["linear", "Even"], ["in", "Slow start"], ["out", "Slow end"], ["inout", "Slow both ends"], ["pingpong", "There and back"]]) els.ease.append(h("option", { value: v, text: t }));
    els.ease.addEventListener("change", () => {
      eachSpec((sp) => (sp.seq.ease = els.ease.value));
      changed(false);
    });
    els.driftRow = h("div", { class: "gen-param" }, h("label", { text: "Drift" }), els.drift);
    els.tree = h("ul", { class: "gen-tree", "aria-label": "Modules" });
    const add = h("select", { id: "genAdd", "aria-label": "Add a module" });
    moduleOptions(add, "+ Add a module");
    add.addEventListener("change", () => {
      const sp = spec();
      if (!sp || !add.value) return;
      eachSpec((x) => {
        const c = G.node(add.value);
        x.root.children.push(c);
        if (x === sp) open.add(c.id);
      });
      add.value = "";
      changed(true);
    });
    els.strip = h("div", { class: "gen-strip", role: "group", "aria-label": "Slides in this set" });
    els.stripNote = h("p", { class: "section-note" });
    els.layers = h("ul", { class: "gen-layers", "aria-label": "Colour layers" });
    els.roles = h("div", { class: "gen-roles" });
    els.checks = h("p", { class: "section-note gen-checks" });
    els.warn = h("p", { class: "gen-warn", hidden: true });
    const resetLayers = h("button", { type: "button", class: "ghost small", text: "Reset layers" });
    resetLayers.addEventListener("click", () => {
      host.setLayers(G.defaultLayers());
      drawRoles();
      drawTree();
      scheduleStrip();
    });

    root.replaceChildren(
      h("legend", { text: "Generate" }),
      (els.multi = h("p", { class: "section-note gen-multi", hidden: true })),
      h("div", { class: "gen-top" }, presetSel, h("label", { for: "genSeed", text: "Seed" }), els.seed, dice, save),
      h(
        "div",
        { class: "gen-seq" },
        h("div", { class: "gen-param gen-select" }, h("label", { for: "genMode", text: "Sequence" }), els.mode),
        els.driftRow,
        h("div", { class: "gen-param" }, h("label", { for: "genMotion", text: "Motion" }), els.motion),
        h("div", { class: "gen-param gen-select" }, h("label", { for: "genEase", text: "Sweep ease" }), els.ease)
      ),
      els.strip,
      els.stripNote,
      h("p", { class: "gen-sub", text: "Modules" }),
      els.tree,
      add,
      h("details", { class: "gen-details", open: true }, h("summary", { text: "Layers and checks" }), els.checks, els.warn, els.layers, h("p", { class: "gen-sub", text: "Which layer each kind of line uses" }), els.roles, resetLayers)
    );
  }

  global.GenUI = {
    /** host: { genSlot(), genSlots(), changed(slot), slides(slot) → { n, w, h, sets, carousel(k) }, layers(), setLayers(L), download(name, text) } */
    mount(el, hostObj) {
      root = el;
      host = hostObj;
      build();
    },
    /** Redraw for the current selection; structure true also rebuilds the module list. */
    refresh() {
      const s = slot();
      if (!s) {
        slotId = null;
        return;
      }
      if (s.id !== slotId) {
        slotId = s.id;
        focusK = 0;
        if (!open.size) walk(s.gen.root, (n) => open.add(n.id));
      }
      const many = slots().length;
      els.multi.hidden = many < 2;
      els.multi.textContent = `Editing ${many} Generate frames together. The panel shows the first; each change goes to all of them.`;
      syncTop();
      drawTree();
      drawRoles();
      scheduleStrip();
    },
    strip: scheduleStrip,
  };
})(window);
