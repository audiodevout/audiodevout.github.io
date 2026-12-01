/** Generate presets: ready-made module stacks to start from. Each returns a fresh spec. */
(function (global) {
  "use strict";
  const G = global.Gen;
  const n = (id, params, kids) => G.node(id, params, kids);
  const swept = (node, sweep) => Object.assign(node, { sweep });
  /** Plate marks come in switched off; tick them in the module list to show them. */
  const marks = (params) => Object.assign(n("marks", params), { on: false });
  const spec = (root, seq) => ({ seed: Math.floor(Math.random() * 99999) + 1, seq: { mode: "new", drift: 0.15, motion: 1, ease: "linear", ...(seq || {}) }, root: n("stack", {}, root) });

  G.PRESETS = [
    { id: "starblocks", name: "Grid star blocks", group: "Patterns", make: () => spec([n("grid", { cols: 3, rows: 2 }, [n("starblock", { frame: false })])]) },
    { id: "starblock", name: "One star block per slide", group: "Patterns", make: () => spec([n("starblock", { cells: 8, rays: 0 })]) },
    { id: "kaleido", name: "Star kaleidoscope", group: "Patterns", make: () => spec([n("mask", { shape: "circle", size: 1 }, [n("symmetry", { mode: "kaleido", folds: 12 }, [n("truchet", { style: "mixed", cell: 2.5 })])])]) },
    { id: "patchwork", name: "Patchwork quilt", group: "Patterns", make: () => spec([n("patchwork", { depth: 5, diag: 0.35 })]) },
    { id: "schotter", name: "Schotter: order dissolving", group: "Patterns", make: () => spec([swept(n("schotter", { disorder: 0 }), { disorder: 1.6 })], { mode: "same" }) },
    { id: "cymatics", name: "Cymatics: a new frequency each slide", group: "Waves", make: () => spec([n("cymatics", { plate: "square" })]) },
    { id: "cymaticsMorph", name: "Cymatics: one plate morphing", group: "Waves", make: () => spec([swept(n("cymatics", { n: 3, m: 5, mix: -1, bands: 2 }), { mix: 1 })], { mode: "same", ease: "inout" }) },
    { id: "cymaticsRound", name: "Cymatics: round plate with sand", group: "Waves", make: () => spec([n("cymatics", { plate: "circle", style: "both", bands: 1 })]) },
    { id: "interference", name: "Wave interference", group: "Waves", make: () => spec([n("interference", { sources: 3 }), marks({ reg: 0, scale: 5, plate: "λ {n}/{N}" })], { mode: "same" }) },
    { id: "harmono", name: "Harmonograph", group: "Waves", make: () => spec([n("harmonograph")]) },
    { id: "orbital", name: "Orbital chart", group: "Physics", make: () => spec([n("orbital")], { mode: "same" }) },
    { id: "fields", name: "Charge field lines", group: "Physics", make: () => spec([n("fieldlines"), marks({ corners: true, reg: 0, plate: "FIG. {n}" })]) },
    { id: "vectors", name: "Vector field with streamlines", group: "Physics", make: () => spec([n("vectorfield", { field: "curl", spacing: 1.6 }), n("flowfield", { count: 40, sep: 1.6, minLen: 6, mode: "curl" })]) },
    { id: "nbody", name: "N-body orbits", group: "Physics", make: () => spec([n("trajectories"), n("axes", { curve: "none", grid: "dotted", xLabel: "x", yLabel: "y" })]) },
    { id: "attractor", name: "Lorenz attractor turning", group: "Physics", make: () => spec([swept(n("attractor", { yaw: 0 }), { yaw: 180 })], { mode: "same" }) },
    { id: "pendulum", name: "Double pendulum, new start each slide", group: "Physics", make: () => spec([n("pendulum", { view: "both" })]) },
    { id: "spine", name: "Spine", group: "Organic", make: () => spec([swept(n("spine", { yaw: -40 }), { yaw: 40 })], { mode: "same" }) },
    { id: "flow", name: "Flow field", group: "Organic", make: () => spec([n("flowfield")], { mode: "drift" }) },
    { id: "torrent", name: "Torrential noise, stirred slide to slide", group: "Organic", make: () => spec([n("torrent")], { mode: "same", motion: 0.6 }) },
    { id: "torrentNew", name: "Torrential noise, a new storm each slide", group: "Organic", make: () => spec([n("torrent", { lines: 46, warp: 3.4, scale: 10 })]) },
    { id: "glyphs", name: "Morse glyph field", group: "Organic", make: () => spec([n("glyphfield")], { mode: "same", motion: 0.5 }) },
    { id: "morse", name: "Morse message across the slides", group: "Organic", make: () => spec([n("glyphfield", { content: "morse", lit: 0.8, vertical: 0.3 })], { mode: "same", motion: 0.4 }) },
    { id: "topo", name: "Topographic map", group: "Diagram", make: () => spec([n("topo"), n("glyphs", { count: 6, threads: 1 }), marks({ reg: 0, plate: "SHEET {c}" })], { mode: "drift" }) },
    {
      id: "plate",
      name: "Science plate composition",
      group: "Diagram",
      make: () =>
        spec([
          n("topo", { levels: 10, labels: false, dashMinor: true }),
          n("construction", { lines: 5, circles: 3 }),
          n("glyphs", { count: 14 }),
          n("databox", { anchor: "tr" }),
          n("text", { text: "FIG. {n}", anchor: "bl", size: 1.4 }),
        ]),
    },
    { id: "collage", name: "Collage from the whole library", group: "Diagram", make: () => spec([n("collage", { pieces: 7 }), marks({ reg: 0, scale: 0, plate: "{c}" })]) },
    {
      id: "poem",
      name: "Text: one line per slide",
      group: "Text",
      make: () =>
        spec([n("ripples", { drops: 4 }), n("text", { text: "the light was digital\nthen it was red\nthen it was yellow\nthen it went through", mode: "line", anchor: "c", size: 1.7, dx: 0, dy: 0, wrapMm: 32, font: "mono", box: true, knock: true })], { mode: "new" }),
    },
    { id: "type", name: "Text: typewriter reveal", group: "Text", make: () => spec([n("text", { text: "every slide a little more of the sentence appears", mode: "reveal", anchor: "c", wrapMm: 30, size: 2.2, dx: 0, dy: 0, font: "mono" })], { mode: "same" }) },
    { id: "empty", name: "Empty stack", group: "Start", make: () => spec([]) },
  ];

  G.preset = (id) => {
    const p = G.PRESETS.find((q) => q.id === id) || G.PRESETS[0];
    return p.make();
  };
})(window);
