/**
 * work-detail.js — shared work metadata, body, and media rendering
 * Work pages: images + videos in one carousel (js/carousel.js), Bandcamp players below.
 */
(function () {
  'use strict';

  var utils = window.portfolioUtils || {};
  var getYoutubeId = utils.getYoutubeId || function () { return ''; };
  var isYoutubeUrl = utils.isYoutubeUrl || function (url) {
    return url && (url.indexOf('youtube') !== -1 || url.indexOf('youtu.be') !== -1);
  };
  var esc = utils.esc || function (s) { return (s == null || s === '') ? '' : String(s); };
  var resolveAssetSrc = utils.resolveAssetSrc || function (src) { return src; };

  var BANDCAMP_TRACK_EMBED = 'https://bandcamp.com/EmbeddedPlayer/track=';
  var BANDCAMP_ALBUM_EMBED = 'https://bandcamp.com/EmbeddedPlayer/album=';
  var BANDCAMP_TRACK_OPTS = '/size=large/bgcol=000000/linkcol=ffffff/tracklist=true/artwork=large/transparent=true/';
  var BANDCAMP_ALBUM_OPTS = '/size=large/bgcol=000000/linkcol=ffffff/tracklist=true/transparent=true/';

  function bandcampEmbedSrc(entry) {
    if (entry && entry.albumId) {
      return BANDCAMP_ALBUM_EMBED + entry.albumId + BANDCAMP_ALBUM_OPTS;
    }
    return BANDCAMP_TRACK_EMBED + entry.trackId + BANDCAMP_TRACK_OPTS;
  }

  function bandcampEmbedHeight(entry) {
    return entry && entry.albumId ? 640 : 472; /* albums show their tracklist */
  }

  function buildBandcampFigure(entry) {
    var fig = document.createElement('figure');
    fig.className = 'work-page__figure work-page__figure--bandcamp';
    var wrap = document.createElement('div');
    wrap.className = 'work-page__embed work-page__embed--bandcamp';
    var bc = document.createElement('iframe');
    bc.src = bandcampEmbedSrc(entry);
    bc.title = entry.title || 'Bandcamp';
    bc.className = 'lightbox__iframe--bandcamp';
    bc.style.border = '0';
    bc.width = '350';
    bc.height = String(bandcampEmbedHeight(entry));
    bc.loading = 'lazy';
    wrap.appendChild(bc);
    fig.appendChild(wrap);
    return fig;
  }

  /* Carousel (images + videos) then Bandcamp players. A carousel baked at build
     time is kept when its media still matches the live data (data-sig). */
  function renderWorkMediaStack(container, item) {
    var carousel = window.portfolioCarousel;
    var tracks = (item.bandcampTracks || []).filter(function (t) { return t && (t.trackId || t.albumId); });
    var list = carousel ? carousel.mediaList(item) : [];
    var baked = container.querySelector('[data-carousel]');
    var bakedBandcamp = container.querySelectorAll('.work-page__figure--bandcamp').length;
    var keep = baked && carousel && baked.getAttribute('data-sig') === carousel.signature(item) &&
      bakedBandcamp === tracks.length;

    container.className = 'work-page__media-stack';
    container.hidden = list.length === 0 && tracks.length === 0;

    if (keep) {
      carousel.hydrate(baked);
      return { mediaItems: list };
    }

    container.innerHTML = '';
    if (carousel && list.length) {
      var section = carousel.build(item);
      container.appendChild(section);
      carousel.hydrate(section);
    }
    tracks.forEach(function (t) { container.appendChild(buildBandcampFigure(t)); });
    return { mediaItems: list };
  }

  function pauseVideosInElement(el) {
    if (!el) return;
    el.querySelectorAll('video').forEach(function (v) {
      try { v.pause(); } catch (e) { /* noop */ }
    });
  }

  function renderWorkMeta(els, item, opts) {
    opts = opts || {};
    var minimal = !!opts.minimal;

    if (els.title) els.title.textContent = item.title || '';
    if (els.category) {
      els.category.textContent = item.category || '';
      els.category.hidden = minimal;
    }
    if (els.meta) {
      var metaParts = [item.date, item.venue, item.location].filter(Boolean);
      els.meta.textContent = metaParts.join(' · ');
      els.meta.hidden = minimal || metaParts.length === 0;
    }
  }

  /* ---------- Links: one rule everywhere ----------
     another website  -> opens in a new tab, marked ↗
     this portfolio   -> same tab, marked →            */
  function collectLinks(item) {
    var out = [];
    var urls = item.urls || {};
    function add(href, label) {
      if (!href) return;
      out.push({ href: href, label: String(label || 'Link').replace(/\s*↗\s*$/, '') });
    }
    if (urls.link) {
      add(urls.link, urls.linkLabel || (urls.kunstpunt ? 'NP3' : (urls.profile ? 'Show' : 'Website')));
    }
    add(urls.akerk, 'Akerk');
    add(urls.profile, 'Profile');
    add(urls.kunstpunt, 'Kunstpunt');
    add(urls.instagram, 'Instagram');
    add(urls.patreon, 'Patreon');
    add(urls.pdf, 'Read the paper (PDF)');
    if (Array.isArray(urls.links)) {
      urls.links.forEach(function (entry) {
        if (entry && entry.url) add(entry.url, entry.label);
      });
    }
    (item.bandcampTracks || []).forEach(function (t) {
      if (t && t.url) add(t.url, 'Listen on Bandcamp');
    });
    return out;
  }

  function buildLink(entry) {
    var external = /^https?:\/\//i.test(entry.href);
    var link = document.createElement('a');
    link.className = 'work-page__link';
    link.href = external ? entry.href : resolveAssetSrc(entry.href);
    link.textContent = entry.label;
    var mark = document.createElement('span');
    mark.className = 'work-page__link-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = external ? '↗' : '→';
    link.appendChild(document.createTextNode(' '));
    link.appendChild(mark);
    if (external) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      var sr = document.createElement('span');
      sr.className = 'visually-hidden';
      sr.textContent = ' (opens another site in a new tab)';
      link.appendChild(sr);
    }
    return link;
  }

  function appendExternalLinks(container, item) {
    var links = collectLinks(item);
    if (!links.length) return;
    var list = document.createElement('ul');
    list.className = 'work-page__linklist';
    links.forEach(function (entry) {
      var li = document.createElement('li');
      li.appendChild(buildLink(entry));
      list.appendChild(li);
    });
    container.appendChild(list);
  }

  function makeLabel(text, tag) {
    var el = document.createElement(tag || 'p');
    el.className = 'work-page__label';
    el.textContent = text;
    return el;
  }

  /* Blank lines split paragraphs; a short line with no end punctuation reads as a label ("Credits") */
  function appendParagraphs(container, text) {
    String(text || '').split(/\n\s*\n/).forEach(function (block) {
      var trimmed = block.trim();
      if (!trimmed) return;
      if (trimmed.length < 32 && !/[.!?:;)]$/.test(trimmed) && trimmed.indexOf('\n') === -1) {
        container.appendChild(makeLabel(trimmed, 'h2'));
        return;
      }
      var p = document.createElement('p');
      p.className = 'work-page__para';
      trimmed.split('\n').forEach(function (line, i) {
        if (i > 0) p.appendChild(document.createElement('br'));
        p.appendChild(document.createTextNode(line));
      });
      container.appendChild(p);
    });
  }

  function factRows(item) {
    var rows = [];
    function add(label, value) {
      if (value) rows.push([label, String(value)]);
    }
    if (item.kind === 'exhibition') {
      add('Date', item.date);
      add('Venue', item.venue);
      add('Location', item.location);
      add('Role', item.category);
    } else {
      var year = item.year || (item.youtubeDate ? String(item.youtubeDate).slice(0, 4) : '') || item.date;
      add('Year', year);
      add('Medium', item.medium);
      add('Dimensions', item.dimensions);
    }
    return rows;
  }

  function renderWorkBody(container, item, opts) {
    opts = opts || {};
    var minimal = !!opts.minimal;
    container.innerHTML = '';
    if (minimal) return;

    var text = document.createElement('div');
    text.className = 'work-page__text';
    if (item.fullDescription) {
      text.appendChild(makeLabel('About', 'h2'));
      appendParagraphs(text, item.fullDescription);
    }
    container.appendChild(text);

    var rows = factRows(item);
    var links = collectLinks(item);
    if (!rows.length && !links.length) return;

    var facts = document.createElement('aside');
    facts.className = 'work-page__facts';
    facts.setAttribute('aria-label', 'Details');

    if (rows.length) {
      var dl = document.createElement('dl');
      dl.className = 'work-page__factlist';
      rows.forEach(function (row) {
        var wrap = document.createElement('div');
        var dt = document.createElement('dt');
        dt.textContent = row[0];
        var dd = document.createElement('dd');
        dd.textContent = row[1];
        wrap.appendChild(dt);
        wrap.appendChild(dd);
        dl.appendChild(wrap);
      });
      facts.appendChild(dl);
    }

    if (links.length) {
      facts.appendChild(makeLabel('Links'));
      appendExternalLinks(facts, item);
    }

    container.appendChild(facts);
    container.classList.add('work-page__intro--split');
  }

  function renderWorkMedia(container, item) {
    return renderWorkMediaStack(container, item);
  }

  window.portfolioWorkDetail = {
    pauseVideosInElement: pauseVideosInElement,
    renderWorkMeta: renderWorkMeta,
    renderWorkBody: renderWorkBody,
    renderWorkMedia: renderWorkMedia,
    renderWorkMediaStack: renderWorkMediaStack
  };
})();
