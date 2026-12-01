/**
 * carousel.js — work-page media carousel (2026-12-01)
 *
 * One equal-height filmstrip for every image and local video of a work.
 * Each slide keeps its own aspect ratio (nothing cropped, nothing letterboxed);
 * the strip runs off the right edge so the next slide always peeks in.
 * Scrolling is native scroll-snap (swipe, trackpad, keys); this file only adds
 * the counter, keys, video handling and fullscreen.
 *
 * Markup is baked at build time by scripts/generate-work-pages.js
 * (buildCarouselHtml) and mirrored by build() below for live data.
 *
 * portfolioCarousel.mediaList(item)        → ordered slides for a work
 * portfolioCarousel.build(item, opts)      → <section class="carousel"> (work pages, gallery rows)
 * portfolioCarousel.hydrate(sectionEl)     → wires a baked or built carousel
 * portfolioCarousel.signature(item)        → matches data-sig on baked markup
 */
(function () {
  'use strict';

  var utils = window.portfolioUtils || {};
  var resolveAssetSrc = utils.resolveAssetSrc || function (src) { return src; };
  var getYoutubeId = utils.getYoutubeId || function () { return ''; };
  var isYoutubeUrl = utils.isYoutubeUrl || function (url) {
    return url && (url.indexOf('youtube') !== -1 || url.indexOf('youtu.be') !== -1);
  };

  var EAGER = 2;

  function sizeFor(src) {
    var sizes = window.__IMAGE_SIZES__ || {};
    return sizes[String(src || '').replace(/^\.?\//, '')] || null;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ---------- Data → slides ----------
     Order: heroVideo, images (data order), other local videos, YouTube.
     Mirrored in scripts/generate-work-pages.js carouselMedia(). */
  function mediaList(item) {
    var out = [];
    var hero = item.heroVideo || '';
    var videos = Array.isArray(item.videos) ? item.videos : [];
    var alts = item.imageAlts || {};
    if (hero && !isYoutubeUrl(hero)) out.push({ type: 'video', src: hero });
    (item.images || []).forEach(function (src) {
      if (typeof src === 'string' && src) out.push({ type: 'image', src: src, alt: alts[src] || '' });
    });
    var youtube = [];
    videos.forEach(function (url) {
      if (!url || url === hero) return;
      if (isYoutubeUrl(url)) {
        var id = getYoutubeId(url);
        if (id) youtube.push({ type: 'youtube', id: id });
      } else {
        out.push({ type: 'video', src: url });
      }
    });
    return out.concat(youtube);
  }

  /* Short hash of the slide list; baked pages carry it as data-sig so live
     data only rebuilds the carousel when the media actually changed */
  function signature(item) {
    var str = mediaList(item).map(function (m) { return m.type + ':' + (m.src || m.id); }).join('|');
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function ratioFor(m) {
    if (m.type === 'youtube') return 16 / 9;
    var d = sizeFor(m.src);
    return d && d[1] ? d[0] / d[1] : (m.type === 'video' ? 9 / 16 : 1.5);
  }

  function kindLabel(m) {
    return m.type === 'image' ? 'image' : 'video';
  }

  /* ---------- Build (live data; mirrors the baked markup) ---------- */
  function el(tag, cls, attrs) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  /* opts.eager: how many leading images load eagerly (default 2; 0 = all lazy)
     opts.variant: extra modifier class, e.g. 'gallery' → carousel--gallery */
  function build(item, opts) {
    opts = opts || {};
    var eager = typeof opts.eager === 'number' ? opts.eager : EAGER;
    var list = mediaList(item);
    var title = item.title || 'Untitled';
    var total = list.length;
    var root = el('section', 'carousel' + (opts.variant ? ' carousel--' + opts.variant : '') + (total === 1 ? ' carousel--single' : ''), {
      'data-carousel': '',
      'data-sig': signature(item),
      'aria-roledescription': 'carousel',
      'aria-label': title + ', media'
    });
    var track = el('div', 'carousel__track', { tabindex: '0', 'aria-label': title + ', ' + total + (total === 1 ? ' item' : ' items') });

    list.forEach(function (m, i) {
      var slide = el('figure', 'carousel__slide carousel__slide--' + m.type, {
        role: 'group',
        'aria-roledescription': 'slide',
        'aria-label': (i + 1) + ' of ' + total + ', ' + kindLabel(m),
        style: '--ar: ' + ratioFor(m).toFixed(4)
      });
      var d = m.src ? sizeFor(m.src) : null;
      if (m.type === 'image') {
        var img = el('img', '', {
          src: resolveAssetSrc(m.src),
          alt: m.alt || (total > 1 ? title + ', image ' + (i + 1) + ' of ' + total : title),
          loading: i < eager ? 'eager' : 'lazy',
          decoding: 'async'
        });
        if (i === 0 && eager > 0) img.setAttribute('fetchpriority', 'high');
        if (d) { img.width = d[0]; img.height = d[1]; }
        slide.appendChild(img);
      } else if (m.type === 'video') {
        var v = el('video', '', { src: resolveAssetSrc(m.src) + '#t=0.1', preload: 'none', playsinline: '', loop: '', controls: '' });
        if (d) { v.width = d[0]; v.height = d[1]; }
        slide.appendChild(v);
      } else {
        var a = el('a', 'carousel__yt', {
          href: 'https://www.youtube.com/watch?v=' + m.id,
          'data-youtube': m.id,
          target: '_blank',
          rel: 'noopener noreferrer'
        });
        a.textContent = 'Watch on YouTube ↗';
        slide.appendChild(a);
      }
      track.appendChild(slide);
    });
    root.appendChild(track);
    root.appendChild(buildBar(total));
    return root;
  }

  function buildBar(total) {
    var bar = el('div', 'carousel__bar');
    if (total < 2) bar.hidden = true;
    var prev = el('button', 'carousel__step', { type: 'button', 'data-step': '-1', 'aria-label': 'Previous' });
    prev.textContent = '←';
    var count = el('p', 'carousel__count');
    count.innerHTML = '<span data-current>01</span> / ' + pad(total);
    var next = el('button', 'carousel__step', { type: 'button', 'data-step': '1', 'aria-label': 'Next' });
    next.textContent = '→';
    var progress = el('span', 'carousel__progress', { 'aria-hidden': 'true' });
    progress.appendChild(el('span'));
    [prev, count, next, progress].forEach(function (n) { bar.appendChild(n); });
    return bar;
  }

  /* ---------- Hydrate ---------- */
  function hydrate(root) {
    if (!root || root.__carousel) return root && root.__carousel;
    var track = root.querySelector('.carousel__track');
    var slides = Array.prototype.slice.call(root.querySelectorAll('.carousel__slide'));
    if (!track || !slides.length) return null;
    var total = slides.length;
    var bar = root.querySelector('.carousel__bar');
    var prevBtn = root.querySelector('[data-step="-1"]');
    var nextBtn = root.querySelector('[data-step="1"]');
    var currentEl = root.querySelector('[data-current]');
    var progress = root.querySelector('.carousel__progress > span');
    /* Close: only shown in fullscreen (click an image or press Enter to open) */
    var fullBtn = el('button', 'carousel__text-btn carousel__close', { type: 'button' });
    fullBtn.textContent = 'Close';
    fullBtn.hidden = true;
    if (bar) bar.appendChild(fullBtn);
    var live = el('p', 'visually-hidden', { 'aria-live': 'polite' });
    root.appendChild(live);

    var current = -1;
    var announce = false;
    var lastFocus = null;

    root.classList.add('is-ready');

    /* The last slide must be able to reach the start edge: spacer after it */
    function sizeEnd() {
      var full = root.classList.contains('is-full');
      /* Strip runs from the content edge to the right edge of the window;
         no slide gets wider than the content column */
      root.style.setProperty('--carousel-max', root.clientWidth + 'px');
      if (full) {
        track.style.width = '';
      } else {
        var bleed = document.documentElement.clientWidth - root.getBoundingClientRect().left;
        track.style.width = Math.max(root.clientWidth, Math.floor(bleed)) + 'px';
      }
      var last = slides[total - 1];
      var room = Math.max(0, track.clientWidth - last.offsetWidth);
      track.style.setProperty('--carousel-end', room + 'px');
    }

    function nearest() {
      var x = track.scrollLeft;
      var best = 0;
      var bestD = Infinity;
      slides.forEach(function (s, i) {
        var d = Math.abs(s.offsetLeft - x);
        if (root.classList.contains('is-full')) d = Math.abs(s.offsetLeft + s.offsetWidth / 2 - x - track.clientWidth / 2);
        if (d < bestD) { bestD = d; best = i; }
      });
      return best;
    }

    function setActive(i) {
      if (i === current) return;
      if (current >= 0) {
        var old = slides[current];
        old.classList.remove('is-active');
        pauseIn(old);
      }
      current = i;
      var s = slides[i];
      s.classList.add('is-active');
      if (currentEl) currentEl.textContent = pad(i + 1);
      if (progress) progress.style.transform = 'scaleX(' + ((i + 1) / total) + ')';
      if (prevBtn) prevBtn.disabled = i === 0;
      if (nextBtn) nextBtn.disabled = i === total - 1;
      warmVideo(s);
      if (announce) {
        live.textContent = s.getAttribute('aria-label');
        announce = false;
      }
    }

    /* While a button or key jump glides, the counter stays on the
       target instead of ticking through every slide on the way */
    var pending = null;
    var pendingTimer = null;

    function clearPending() {
      pending = null;
      clearTimeout(pendingTimer);
    }

    function go(i, opts) {
      opts = opts || {};
      i = Math.max(0, Math.min(total - 1, i));
      announce = !opts.silent;
      var s = slides[i];
      var left = s.offsetLeft;
      if (root.classList.contains('is-full')) left -= (track.clientWidth - s.offsetWidth) / 2;
      left = Math.max(0, Math.min(left, track.scrollWidth - track.clientWidth));
      var smooth = !(opts.instant || prefersReducedMotion());
      clearPending();
      if (smooth && Math.abs(track.scrollLeft - left) > 2) {
        pending = left;
        pendingTimer = setTimeout(clearPending, 1500);
      }
      track.scrollTo({ left: left, behavior: smooth ? 'smooth' : 'auto' });
      setActive(i);
    }

    ['wheel', 'touchstart', 'pointerdown'].forEach(function (type) {
      track.addEventListener(type, clearPending, { passive: true });
    });

    var ticking = false;
    track.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        if (pending !== null) {
          if (Math.abs(track.scrollLeft - pending) > 2) return;
          clearPending();
          return;
        }
        setActive(nearest());
      });
    }, { passive: true });

    /* ---------- Clicks ---------- */
    track.addEventListener('click', function (e) {
      var slide = e.target.closest('.carousel__slide');
      if (!slide) return;
      var i = slides.indexOf(slide);
      if (i !== current) {
        e.preventDefault();
        go(i);
        return;
      }
      if (slide.classList.contains('carousel__slide--image') && !root.classList.contains('is-full')) openFull();
    });

    if (prevBtn) prevBtn.addEventListener('click', function () { go(current - 1); });
    if (nextBtn) nextBtn.addEventListener('click', function () { go(current + 1); });
    fullBtn.addEventListener('click', closeFull);

    /* ---------- Keys ---------- */
    root.addEventListener('keydown', function (e) {
      if (e.target.closest && e.target.closest('video, iframe')) return;
      var full = root.classList.contains('is-full');
      if (e.key === 'ArrowRight') { e.preventDefault(); go(current + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(current - 1); }
      else if (e.key === 'Home' && e.target === track) { e.preventDefault(); go(0); }
      else if (e.key === 'End' && e.target === track) { e.preventDefault(); go(total - 1); }
      else if (e.key === 'Enter' && e.target === track) {
        e.preventDefault();
        var s = slides[current];
        if (s.classList.contains('carousel__slide--image')) { if (!full) openFull(); }
        else activateMedia(s);
      }
      else if (e.key === 'Escape') {
        if (full) { e.preventDefault(); closeFull(); }
      }
      else if (e.key === 'Tab' && full) trapFocus(e);
    });

    /* ---------- Videos: load near view, play on request, one at a time ---------- */
    function pauseIn(slide) {
      slide.querySelectorAll('video').forEach(function (v) { try { v.pause(); } catch (err) { /* noop */ } });
    }

    function warmVideo(slide) {
      var v = slide.querySelector('video');
      if (!v || v.__warm) return;
      v.__warm = true;
      v.preload = 'metadata';
      try { v.load(); } catch (err) { /* noop */ }
    }

    function fmtTime(s) {
      if (!isFinite(s) || s <= 0) return '';
      s = Math.round(s);
      return Math.floor(s / 60) + ':' + pad(s % 60);
    }

    slides.forEach(function (slide, i) {
      var v = slide.querySelector('video');
      if (v) {
        v.removeAttribute('controls');
        var play = el('button', 'carousel__play', { type: 'button', 'aria-label': 'Play video ' + (i + 1) + ' of ' + total });
        play.innerHTML = '<span aria-hidden="true">▶</span> <span class="carousel__time"></span>';
        slide.appendChild(play);
        v.addEventListener('loadedmetadata', function () {
          var t = fmtTime(v.duration);
          if (t) play.querySelector('.carousel__time').textContent = t;
        });
        v.addEventListener('error', function () { slide.classList.add('is-broken'); });
        play.addEventListener('click', function (e) {
          e.stopPropagation();
          if (i !== current) go(i, { silent: true });
          startVideo(slide);
        });
        v.addEventListener('play', function () {
          slides.forEach(function (o) { if (o !== slide) pauseIn(o); });
        });
      }
      var yt = slide.querySelector('[data-youtube]');
      if (yt) {
        var load = el('button', 'carousel__yt-load', { type: 'button' });
        load.innerHTML = '<span aria-hidden="true">▶</span> Play video<span class="carousel__yt-note">Loads YouTube</span>';
        load.addEventListener('click', function (e) {
          e.stopPropagation();
          if (i !== current) go(i, { silent: true });
          startYoutube(slide, yt.getAttribute('data-youtube'));
        });
        slide.appendChild(load);
      }
      var img = slide.querySelector('img');
      if (img) {
        img.addEventListener('error', function () { slide.classList.add('is-broken'); });
        if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) slide.classList.add('is-broken');
      }
    });

    function startVideo(slide) {
      var v = slide.querySelector('video');
      if (!v) return;
      warmVideo(slide);
      v.controls = true;
      slide.classList.add('is-playing');
      var p = v.play();
      if (p && p.catch) p.catch(function () { /* user can press play in the controls */ });
      v.focus();
    }

    function startYoutube(slide, id) {
      if (slide.querySelector('iframe')) return;
      var f = el('iframe', '', {
        src: 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1',
        title: (root.getAttribute('aria-label') || '').replace(/, media$/, '') + ' (YouTube video)',
        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
        allowfullscreen: ''
      });
      slide.innerHTML = '';
      slide.appendChild(f);
      slide.classList.add('is-playing');
      f.focus();
    }

    function activateMedia(slide) {
      if (slide.querySelector('video')) startVideo(slide);
      var yt = slide.querySelector('[data-youtube]');
      if (yt) startYoutube(slide, yt.getAttribute('data-youtube'));
    }

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { warmVideo(en.target); io.unobserve(en.target); }
        });
      }, { root: track, rootMargin: '0px 50% 0px 50%' });
      slides.forEach(function (s) { if (s.querySelector('video')) io.observe(s); });
    }

    /* ---------- Fullscreen: the same strip, one item per screen ---------- */
    function openFull() {
      if (root.classList.contains('is-full')) return;
      lastFocus = document.activeElement;
      var keep = current;
      root.classList.add('is-full');
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      document.body.classList.add('carousel-open');
      fullBtn.hidden = false;
      if (bar) bar.hidden = false;
      requestAnimationFrame(function () {
        sizeEnd();
        go(keep, { instant: true, silent: true });
        track.focus({ preventScroll: true });
      });
    }

    function closeFull() {
      if (!root.classList.contains('is-full')) return;
      var keep = current;
      root.classList.remove('is-full');
      root.removeAttribute('role');
      root.removeAttribute('aria-modal');
      document.body.classList.remove('carousel-open');
      fullBtn.hidden = true;
      if (bar) bar.hidden = total < 2;
      requestAnimationFrame(function () {
        sizeEnd();
        current = -1;
        go(keep, { instant: true, silent: true });
        var back = lastFocus && root.contains(lastFocus) ? lastFocus : track;
        try { back.focus({ preventScroll: true }); } catch (err) { track.focus(); }
        lastFocus = null;
      });
    }

    function trapFocus(e) {
      var focusable = Array.prototype.filter.call(
        root.querySelectorAll('button, [href], [tabindex="0"], video[controls], iframe'),
        function (n) { return !n.hidden && !n.disabled && n.offsetParent !== null; }
      );
      if (!focusable.length) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        var keep = current;
        sizeEnd();
        current = -1;
        go(keep, { instant: true, silent: true });
      }, 120);
    });

    sizeEnd();
    setActive(0);

    var api = { go: go, open: openFull, close: closeFull, get index() { return current; } };
    root.__carousel = api;
    return api;
  }

  window.portfolioCarousel = {
    mediaList: mediaList,
    signature: signature,
    build: build,
    hydrate: hydrate
  };
})();
