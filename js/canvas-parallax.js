/**
 * canvas-parallax.js — scroll-driven parallax for the "difference" collage canvas.
 * Layers come from js/canvasLayers.parts.js (build via analyze-canvas-images).
 *
 * The canvas is position:fixed (one viewport) so it never affects document scroll height.
 * Each layer is placed once in document space (f = 0..1 down the page) and mapped into
 * the fixed viewport by its speed s. Reduced motion uses s = 1 (layers scroll with the page).
 */
(function () {
  'use strict';

  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var config = window.__CANVAS_LAYERS__;
  var canvas = null;
  var layerEls = [];
  var ticking = false;
  var siteRoot = './';

  function resolveSiteRoot() {
    var scripts = document.getElementsByTagName('script');
    var i;
    for (i = 0; i < scripts.length; i++) {
      var src = scripts[i].src;
      if (src && src.indexOf('canvas-parallax.js') !== -1) {
        return new URL('../', src).href;
      }
    }
    return new URL('./', window.location.href).href;
  }

  function assetUrl(rel) {
    return new URL(rel.replace(/^\.\//, ''), siteRoot).href;
  }

  /** Content height only — header, main and footer bottom edges. */
  function getContentHeight() {
    var bottom = 0;
    var nodes = document.querySelectorAll('.site-header, main, .site-footer');
    var i;

    for (i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      bottom = Math.max(bottom, el.offsetTop + el.offsetHeight);
    }

    var padBottom = 0;
    if (document.body) {
      padBottom = parseFloat(window.getComputedStyle(document.body).paddingBottom) || 0;
    }

    return Math.max(bottom + padBottom, window.innerHeight);
  }

  /* Body class page-XXX → XXX (e.g. "about"), or null. */
  function pageKey() {
    var m = /(?:^|\s)page-([\w-]+)/.exec(document.body.className);
    return m ? m[1] : null;
  }

  function layerSrc(layer) {
    if (layer.byPage) {
      var key = pageKey();
      if (key && layer.byPage[key]) return layer.byPage[key];
    }
    return layer.src;
  }


  /* ---------- Edge-to-edge background images: NOT IN USE (back to the collage, 2026-12-01) ----------
     Square exports for wide screens, portrait glitches for phones. Each page gets
     its own pair, picked from its URL so it stays the same on every visit. */
  var BG_DESKTOP = ["d-cover-0", "d-export-0", "d-export-1", "d-export-10", "d-export-11", "d-export-12", "d-export-13", "d-export-14", "d-export-2", "d-export-3", "d-export-4", "d-export-5", "d-export-6", "d-export-7", "d-export-8", "d-export-9"];
  var BG_PHONE = ["m-glitches-1", "m-glitches-10", "m-glitches-12", "m-glitches-14", "m-glitches-15", "m-glitches-16", "m-glitches-17", "m-glitches-18", "m-glitches-19", "m-glitches-2", "m-glitches-20", "m-glitches-21", "m-glitches-24", "m-glitches-25", "m-glitches-26", "m-glitches-27", "m-glitches-28", "m-glitches-29", "m-glitches-3", "m-glitches-30", "m-glitches-31", "m-glitches-32", "m-glitches-34", "m-glitches-35", "m-glitches-36", "m-glitches-37", "m-glitches-38", "m-glitches-39", "m-glitches-4", "m-glitches-40", "m-glitches-41", "m-glitches-42", "m-glitches-43", "m-glitches-44", "m-glitches-45", "m-glitches-46", "m-glitches-47", "m-glitches-48", "m-glitches-49", "m-glitches-5", "m-glitches-51", "m-glitches-52", "m-glitches-53", "m-glitches-54", "m-glitches-55", "m-glitches-56", "m-glitches-59", "m-glitches-6", "m-glitches-60", "m-glitches-61", "m-glitches-62", "m-glitches-63", "m-glitches-7", "m-glitches-9"];
  var BG_FIXED = { home: 'd-cover-0', gallery: 'd-export-3', exhibitions: 'd-export-14', about: 'd-export-12' };

  function hashString(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function buildBackground() {
    var key = pageKey();
    var path = (window.location.pathname || '').replace(/index\.html$/, '');
    var h = hashString(path);
    // One shared background on every page: export.14 (Atharva, 2026-12-01). The per-page
    // picks below are kept only as a fallback list.
    var desk = 'd-export-14';
    var phone = 'd-export-14';

    var picture = document.createElement('picture');
    picture.className = 'site-bg';
    var source = document.createElement('source');
    source.media = '(max-aspect-ratio: 4/5)';
    source.srcset = assetUrl('./assets/images/backgrounds/' + phone + '.webp');
    var img = document.createElement('img');
    img.src = assetUrl('./assets/images/backgrounds/' + desk + '.webp');
    img.alt = '';
    img.decoding = 'async';
    img.setAttribute('fetchpriority', 'high');
    img.addEventListener('load', function () { picture.classList.add('is-loaded'); });
    picture.appendChild(source);
    picture.appendChild(img);
    canvas.appendChild(picture);
    canvas.classList.add('site-canvas--image');
  }

  function buildLayer(layer) {
    var el = document.createElement('div');
    el.className = 'canvas-layer canvas-layer--' + layer.id;
    el.style.zIndex = String(layer.z || 1);
    if (layer.o != null) el.style.opacity = String(layer.o);
    if (layer.b) el.style.mixBlendMode = layer.b;

    var img = document.createElement('img');
    img.src = assetUrl(layerSrc(layer));
    img.alt = '';
    img.decoding = 'async';
    img.addEventListener('load', requestUpdate);

    el.appendChild(img);
    return el;
  }

  function buildLayers() {
    config.layers.forEach(function (layer) {
      var el = buildLayer(layer);
      canvas.appendChild(el);
      layerEls.push({ el: el, layer: layer });
    });
  }

  function update() {
    ticking = false;
    if (!layerEls.length) return;

    var vh = window.innerHeight;
    var vw = window.innerWidth;
    var mob = vw <= 620;
    var max = Math.max(getContentHeight() - vh, 1);
    var sy = window.scrollY || window.pageYOffset || 0;

    layerEls.forEach(function (entry) {
      var l = entry.layer;
      var s = reducedMotion ? 1 : (l.s != null ? l.s : 0.3);
      var f = l.f || 0;
      var width = (mob && l.mw != null ? l.mw : l.w) * vw / 100;

      entry.el.style.width = width.toFixed(1) + 'px';

      var h = entry.el.offsetHeight || width;
      var y = (f === 0 && l.top != null)
        ? l.top * vh / 100 - sy * s
        : vh / 2 + (f * max - sy) * s - h / 2;
      var x = vw * l.x / 100 - width / 2;

      entry.el.style.transform =
        'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) rotate(' + (l.r || 0) + 'deg)';
    });
  }

  function requestUpdate() {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }

  function init() {
    canvas = document.querySelector('.site-canvas');
    if (!canvas || !config || !Array.isArray(config.layers)) return;

    siteRoot = resolveSiteRoot();

    buildLayers();
    canvas.classList.add('site-canvas--layers');
    update();

    window.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate, { passive: true });
    window.addEventListener('load', requestUpdate);
    document.addEventListener('portfolio:ready', requestUpdate);

    if (typeof ResizeObserver !== 'undefined') {
      var main = document.querySelector('main');
      if (main) new ResizeObserver(requestUpdate).observe(main);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
