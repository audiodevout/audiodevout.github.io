/**
 * work-page.js — progressive enhancement for generated work pages
 */
(function () {
  'use strict';

  var lookup = window.portfolioWorkLookup || {};
  var detail = window.portfolioWorkDetail || {};
  var findPortfolioItem = lookup.findPortfolioItem || function () { return null; };
  var toWorkPageItem = lookup.toWorkPageItem || function (item) { return item; };
  var renderWorkMeta = detail.renderWorkMeta || function () {};
  var renderWorkBody = detail.renderWorkBody || function () {};
  var renderWorkMedia = detail.renderWorkMedia || function () {};

  function getWorkId() {
    var root = document.getElementById('work-page');
    return root ? root.getAttribute('data-work-id') : '';
  }

  function showNotFound() {
    var main = document.getElementById('work-page');
    if (!main) return;
    var article = main.querySelector('.work-page__article');
    if (article) {
      var notice = document.createElement('p');
      notice.className = 'work-page__notice';
      notice.textContent = 'Live project data could not be loaded. Showing saved page content.';
      main.insertBefore(notice, article);
      return;
    }
    main.innerHTML =
      '<div class="work-page__not-found">' +
      '<p>This work page is out of date or the project was removed.</p>' +
      '<a class="work-page__back" href="../../index.html">← Back to home</a>' +
      '</div>';
  }

  /* ---------- Where this page sits: group on home, back link, previous / next ---------- */
  var GROUPS = {
    installation: { label: 'Works', hash: 'works', key: 'installations' },
    performance: { label: 'Performance', hash: 'performance', key: 'performance' },
    sound: { label: 'Sound', hash: 'sound', key: 'soundInstallations' },
    writing: { label: 'Archive', hash: 'archive', key: 'writing' },
    fun: { label: 'Fun Projects', hash: 'fun-projects', key: 'funProjects' },
    exhibition: { label: 'Exhibitions', page: 'exhibitions.html' }
  };

  function slugify(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function titleCase(text) {
    var t = String(text || '');
    if (t !== t.toUpperCase()) return t;
    return t.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); });
  }

  function yearOf(item) {
    if (item.youtubeDate) return parseInt(String(item.youtubeDate).slice(0, 4), 10) || 0;
    if (item.year != null) return parseInt(item.year, 10) || 0;
    var m = String(item.date || '').match(/(\d{4})/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function newestFirst(list) {
    return list
      .map(function (item, index) { return { item: item, index: index }; })
      .sort(function (a, b) {
        var ya = a.item.youtubeDate ? Number(a.item.youtubeDate) : yearOf(a.item);
        var yb = b.item.youtubeDate ? Number(b.item.youtubeDate) : yearOf(b.item);
        return (yb - ya) || (a.index - b.index);
      })
      .map(function (e) { return e.item; });
  }

  function groupFor(found) {
    var data = window.portfolioData || {};
    var projects = data.projects || {};
    var item = found.item;
    var kind = found.kind;
    var group;
    var list;

    if (kind === 'visual') {
      group = { label: titleCase(item.category || 'Visual'), hash: slugify(item.category || 'visual') };
      list = (projects.drawings || []).filter(function (x) { return x.category === item.category; });
      if (item.category === 'VISUAL RESEARCH') group = { label: 'Gallery', page: 'gallery.html' };
    } else {
      group = GROUPS[kind];
      if (!group) return null;
      list = group.key ? (projects[group.key] || []) : (data.exhibitions || []);
    }

    list = list.filter(function (x) { return x && x.id && !x.hideFromHome && !(x.urls && x.urls.page); });
    if (kind !== 'exhibition') list = newestFirst(list);
    return { label: group.label, hash: group.hash, page: group.page, list: list };
  }

  function groupHref(group) {
    if (group.page) return '../../' + group.page;
    return '../../index.html#' + group.hash;
  }

  function enhanceBackLink(group) {
    var back = document.querySelector('.work-page__back');
    if (!back || !group) return;
    back.href = groupHref(group);
    back.textContent = '← ' + group.label;
  }

  function pagerLink(item, dir) {
    var lookup = window.portfolioWorkLookup || {};
    var a = document.createElement('a');
    a.className = 'work-page__pager-link work-page__pager-link--' + dir;
    a.href = lookup.workPageUrl ? lookup.workPageUrl(item.id) : '../' + item.id + '/';
    a.rel = dir;
    var label = document.createElement('span');
    label.className = 'work-page__label';
    label.textContent = dir === 'prev' ? '← Previous' : 'Next →';
    var title = document.createElement('span');
    title.className = 'work-page__pager-title';
    title.textContent = item.title || '';
    a.appendChild(label);
    a.appendChild(title);
    return a;
  }

  function renderPager(group, id) {
    var main = document.getElementById('work-page');
    if (!main || !group || main.querySelector('.work-page__pager')) return;
    var idx = -1;
    group.list.forEach(function (x, i) { if (x.id === id) idx = i; });
    if (idx === -1 || group.list.length < 2) return;
    var prev = group.list[idx - 1];
    var next = group.list[idx + 1];
    if (!prev && !next) return;

    var nav = document.createElement('nav');
    nav.className = 'work-page__pager';
    nav.setAttribute('aria-label', 'More in ' + group.label);
    var row = document.createElement('div');
    row.className = 'work-page__pager-row';
    if (prev) row.appendChild(pagerLink(prev, 'prev'));
    if (next) row.appendChild(pagerLink(next, 'next'));
    nav.appendChild(row);
    main.appendChild(nav);
  }

  function enhancePage() {
    var workId = getWorkId();
    if (!workId) return;

    var found = findPortfolioItem(workId);
    if (!found) {
      showNotFound();
      return;
    }

    var item = toWorkPageItem(found.item, found.kind);
    if (!item || item.id !== workId) {
      showNotFound();
      return;
    }

    var mediaHost = document.querySelector('[data-work-media-host]');
    if (mediaHost) {
      renderWorkMedia(mediaHost, item, { inline: true });
    }

    var bodyHost = document.querySelector('[data-work-body-host]');
    if (bodyHost) {
      var staticDesc = bodyHost.querySelector('.work-page__description');
      renderWorkBody(bodyHost, item, {});
      if (staticDesc && staticDesc.textContent && !item.fullDescription) {
        bodyHost.insertBefore(staticDesc, bodyHost.firstChild);
      } else if (staticDesc) {
        staticDesc.remove();
      }
    }

    var metaEl = document.querySelector('.work-page__meta');
    if (metaEl) {
      renderWorkMeta({ meta: metaEl }, item, {});
    }

    var group = groupFor(found);
    enhanceBackLink(group);
    renderPager(group, workId);
    var root = document.getElementById('work-page');
    if (root && bodyHost && bodyHost.querySelector('.work-page__facts')) root.classList.add('has-facts');

    if (typeof window.refreshScrollReveal === 'function') {
      window.refreshScrollReveal();
    }
  }


  function init() {
    /* Baked carousel works before live data arrives */
    var baked = document.querySelector('[data-work-media-host] [data-carousel]');
    if (baked && window.portfolioCarousel) window.portfolioCarousel.hydrate(baked);
    if (window.portfolioData) {
      enhancePage();
    } else {
      document.addEventListener('portfolio:ready', enhancePage);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
