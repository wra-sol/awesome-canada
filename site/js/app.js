/**
 * Awesome Canada Directory — Client-side app
 * Loads resources.json + meta.json, provides search, filter, sort, pagination.
 * Filter/search/sort/view state is mirrored into the URL so views are shareable.
 *
 * URL state and field sorting use the vendored CHS packages:
 *   @chester-hill-solutions/search-params  (getListParam/setListParam upstreamed)
 *   @chester-hill-solutions/sort           (null-aware comparators)
 * Refresh the copies with scripts/sync-chs-vendor.sh; do not edit them here.
 */
import {
  getIntParam,
  getListParam,
  getOptionalStringParam,
  getStringParam,
  setListParam,
  updateSearchParams,
} from './vendor/chester-hill-solutions/search-params/index.js';
import { compareNullableValues } from './vendor/chester-hill-solutions/sort/index.js';

(function () {
  'use strict';

  const ITEMS_PER_PAGE = 24;
  // Trending is only worth a block when there is real recent activity; below
  // this many liked resources the strip is noise, so it stays hidden entirely.
  const TRENDING_MIN_ITEMS = 3;
  const COOLDOWN_KEY = 'ac-like-cooldowns';
  const SEED_KEY = 'ac-shuffle-seed';
  let allResources = [];
  let filteredResources = [];
  let categoryTitles = {};
  let kindTitles = {};
  let currentPage = 1;
  let currentView = 'grid';

  // Likes state
  let likeCounts = {};             // url -> all-time like count (server)
  let cooldowns = readCooldowns(); // url -> epoch ms when re-like allowed
  const topCache = {};             // window -> Promise of [{url, count}]
  let trendingWindow = 'day';      // active trending strip window
  let trendingShown = false;       // becomes true once the strip has earned its place

  // DOM refs
  const gridEl = document.getElementById('resources-grid');
  const tableEl = document.getElementById('resources-table');
  const paginationEl = document.getElementById('pagination');
  const emptyEl = document.getElementById('empty-state');
  const contextEl = document.getElementById('results-context');
  const searchInput = document.getElementById('search-input');
  const searchClear = document.getElementById('search-clear');
  const sortSelect = document.getElementById('sort-select');
  const statsBar = document.getElementById('resource-count');
  const filtersToggle = document.getElementById('filters-toggle');
  const filtersPanel = document.getElementById('filters-panel');
  const filterKind = document.getElementById('filter-kind');
  const filterLevel = document.getElementById('filter-level');
  const filterCategory = document.getElementById('filter-category');
  const filterRegion = document.getElementById('filter-region');
  const resetBtn = document.getElementById('filters-reset');
  const emptyReset = document.getElementById('empty-reset');
  const viewBtns = document.querySelectorAll('.view-btn');
  const trendingEl = document.getElementById('trending');
  const trendingItemsEl = document.getElementById('trending-items');
  const trendingTabs = document.querySelectorAll('.trending-tab');

  // Active filters
  const activeFilters = {
    kind: new Set(),
    level: new Set(),
    category: new Set(),
    region: new Set(),
    search: ''
  };

  // Load data
  Promise.all([
    fetch('data/resources.json').then(r => r.json()),
    fetch('data/meta.json').then(r => r.json()).catch(() => ({ categories: {} })),
    fetch('api/likes/all').then(r => r.ok ? r.json() : { counts: {} }).catch(() => ({ counts: {} }))
  ])
    .then(([data, meta, likes]) => {
      allResources = data.map((r, i) => ({ ...r, _id: i }));
      categoryTitles = meta.categories || {};
      kindTitles = meta.kinds || {};
      likeCounts = likes.counts || {};
      document.body.classList.remove('app-loading');
      document.body.classList.add('app-ready');
      initFilters();
      initDaily();
      initTrending();
      readStateFromUrl();
      applyFilters();
    })
    .catch(err => {
      console.error('Failed to load resources:', err);
      document.body.classList.remove('app-loading');
      document.body.classList.add('app-error');
      statsBar.textContent = 'Directory unavailable';
      gridEl.innerHTML = '<div class="noscript-note"><p>Could not load the directory data. Please refresh, or <a href="https://github.com/wra-sol/awesome-canada#readme">read the list on GitHub</a>.</p></div>';
    });

  function catLabel(id) {
    return categoryTitles[id] || id;
  }

  function kindLabel(id) {
    return kindTitles[id] || id;
  }

  // ---- URL state ----
  function readStateFromUrl() {
    const p = new URLSearchParams(location.search);
    const rawQuery = getStringParam(p, 'q');
    activeFilters.search = rawQuery.toLowerCase();
    searchInput.value = rawQuery;
    searchClear.classList.toggle('visible', activeFilters.search.length > 0);

    for (const [param, key] of [['kind', 'kind'], ['level', 'level'], ['cat', 'category'], ['region', 'region']]) {
      getListParam(p, param).forEach(v => activeFilters[key].add(v));
    }
    document.querySelectorAll('.filter-checkboxes input[type="checkbox"]').forEach(cb => {
      cb.checked = activeFilters[cb.dataset.filter].has(cb.value);
    });

    const sort = getOptionalStringParam(p, 'sort');
    if (sort && [...sortSelect.options].some(o => o.value === sort)) {
      sortSelect.value = sort;
    }
    if (getOptionalStringParam(p, 'view') === 'table') setView('table');
    const page = getIntParam(p, 'page', { min: 1 });
    if (page != null) currentPage = page;
  }

  function writeStateToUrl() {
    let updates = {
      q: activeFilters.search ? searchInput.value.trim() : null,
      sort: sortSelect.value !== 'random' ? sortSelect.value : null,
      view: currentView !== 'grid' ? currentView : null,
      page: currentPage > 1 ? currentPage : null,
    };
    updates = setListParam(updates, 'kind', [...activeFilters.kind]);
    updates = setListParam(updates, 'level', [...activeFilters.level]);
    updates = setListParam(updates, 'cat', [...activeFilters.category]);
    updates = setListParam(updates, 'region', [...activeFilters.region]);
    const next = updateSearchParams(new URLSearchParams(), updates);
    const qs = next.toString();
    history.replaceState(null, '', qs ? '?' + qs : location.pathname);
  }

  // Init filter UI
  function initFilters() {
    renderCheckboxes(filterKind, countBy(allResources, 'kind'), 'kind', kindLabel);
    renderCheckboxes(filterLevel, countBy(allResources, 'level'), 'level', v => v);
    renderCheckboxes(filterCategory, countBy(allResources, 'category'), 'category', catLabel);
    renderCheckboxes(filterRegion, countBy(allResources, 'jurisdiction'), 'region', v => v);
  }

  function countBy(arr, key) {
    const counts = {};
    arr.forEach(r => {
      const v = r[key] || 'Unknown';
      counts[v] = (counts[v] || 0) + 1;
    });
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  function renderCheckboxes(container, items, filterKey, labelFn) {
    container.innerHTML = '';
    items.forEach(([value, count]) => {
      const label = document.createElement('label');
      label.innerHTML = `
        <input type="checkbox" value="${escapeHtml(value)}" data-filter="${filterKey}">
        <span>${escapeHtml(labelFn(value))}</span>
        <span class="filter-count">${count}</span>
      `;
      container.appendChild(label);
    });

    container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        const key = cb.dataset.filter;
        const val = cb.value;
        if (cb.checked) activeFilters[key].add(val);
        else activeFilters[key].delete(val);
        acTrack('filter_directory', { filter_type: key, filter_value: val, action: cb.checked ? 'add' : 'remove' });
        currentPage = 1;
        applyFilters();
      });
    });
  }

  // Search
  let searchTimeout;
  let lastTrackedSearch = '';
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
      activeFilters.search = searchInput.value.trim().toLowerCase();
      searchClear.classList.toggle('visible', activeFilters.search.length > 0);
      if (activeFilters.search && activeFilters.search !== lastTrackedSearch) {
        lastTrackedSearch = activeFilters.search;
        acTrack('search', { search_term: activeFilters.search.slice(0, 100) });
      }
      currentPage = 1;
      applyFilters();
    }, 300);
  });

  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    activeFilters.search = '';
    searchClear.classList.remove('visible');
    currentPage = 1;
    applyFilters();
  });

  // Sort
  sortSelect.addEventListener('change', () => {
    if (sortSelect.value.startsWith('likes-')) likesSortToken++; // supersede in-flight sorts
    acTrack('sort_directory', { sort_option: sortSelect.value });
    currentPage = 1;
    applyFilters();
  });

  // View toggle
  function setView(view) {
    currentView = view;
    viewBtns.forEach(b => {
      const active = b.dataset.view === view;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  viewBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      setView(btn.dataset.view);
      acTrack('switch_view', { view: btn.dataset.view });
      renderResults();
      writeStateToUrl();
    });
  });

  // Reset
  resetBtn.addEventListener('click', resetAll);
  emptyReset.addEventListener('click', resetAll);

  contextEl?.addEventListener('click', (e) => {
    const chip = e.target.closest('.context-chip');
    if (!chip) return;
    const type = chip.dataset.filterType;
    const value = chip.dataset.filterValue;
    if (type === 'search') {
      activeFilters.search = '';
      searchInput.value = '';
      searchClear.classList.remove('visible');
    } else if (activeFilters[type]) {
      activeFilters[type].delete(value);
      const box = document.querySelector(
        `.filter-checkboxes input[data-filter="${type}"][value="${CSS.escape(value)}"]`
      );
      if (box) box.checked = false;
    }
    currentPage = 1;
    applyFilters();
  });

  function resetAll() {
    activeFilters.kind.clear();
    activeFilters.level.clear();
    activeFilters.category.clear();
    activeFilters.region.clear();
    activeFilters.search = '';
    searchInput.value = '';
    searchClear.classList.remove('visible');
    sortSelect.value = 'random';

    document.querySelectorAll('.filter-checkboxes input[type="checkbox"]').forEach(cb => {
      cb.checked = false;
    });

    currentPage = 1;
    applyFilters();
  }

  // Mobile filter toggle
  filtersToggle.addEventListener('click', () => {
    const isOpen = filtersPanel.classList.toggle('open');
    filtersToggle.setAttribute('aria-expanded', isOpen);
    filtersToggle.querySelector('.filters-toggle-icon').textContent = isOpen ? '▴' : '▾';
  });

  // Apply filters + sort + paginate
  function applyFilters() {
    filteredResources = allResources.filter(r => {
      if (activeFilters.kind.size > 0 && !activeFilters.kind.has(r.kind)) return false;
      if (activeFilters.level.size > 0 && !activeFilters.level.has(r.level)) return false;
      if (activeFilters.category.size > 0 && !activeFilters.category.has(r.category)) return false;
      if (activeFilters.region.size > 0 && !activeFilters.region.has(r.jurisdiction)) return false;
      if (activeFilters.search) {
        const q = activeFilters.search;
        const text = `${r.name} ${r.description} ${r.tags?.join(' ') || ''}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    const sortVal = sortSelect.value;
    sortResources(filteredResources, sortVal);

    statsBar.textContent = `${filteredResources.length} of ${allResources.length} resources`;
    renderResults();
    writeStateToUrl();
  }

  // Persistent results context: what is being scanned, and how much of it.
  function renderContext(totalPages) {
    if (!contextEl) return;
    const total = allResources.length;
    const shown = filteredResources.length;
    const chips = [];
    if (activeFilters.search) {
      chips.push(chipHtml('search', '', `\u201c${searchInput.value.trim()}\u201d`));
    }
    const filterLabels = [
      ['kind', kindLabel],
      ['level', (v) => v],
      ['category', catLabel],
      ['region', (v) => v],
    ];
    for (const [key, labelFn] of filterLabels) {
      for (const value of activeFilters[key]) chips.push(chipHtml(key, value, labelFn(value)));
    }
    const count = shown === total
      ? `${total.toLocaleString('en-CA')} resources`
      : `${shown.toLocaleString('en-CA')} of ${total.toLocaleString('en-CA')} resources`;
    const page = totalPages > 1
      ? ` \u00b7 Page ${currentPage} of ${totalPages}`
      : '';
    contextEl.innerHTML =
      `<div class="context-chips">${chips.join('')}</div>` +
      `<div class="context-meta"><span class="context-count">${count}${page}</span></div>`;
  }

  function chipHtml(type, value, label) {
    return `<button type="button" class="context-chip" data-filter-type="${escapeHtml(type)}"` +
      ` data-filter-value="${escapeHtml(value)}" aria-label="Remove filter: ${escapeHtml(label)}">` +
      `${escapeHtml(label)}<span aria-hidden="true">\u00d7</span></button>`;
  }

  function renderResults() {
    const totalPages = Math.max(1, Math.ceil(filteredResources.length / ITEMS_PER_PAGE));
    if (currentPage > totalPages) currentPage = totalPages;
    if (currentPage < 1) currentPage = 1;

    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    const pageItems = filteredResources.slice(start, start + ITEMS_PER_PAGE);

    if (filteredResources.length === 0) {
      gridEl.hidden = true;
      tableEl.hidden = true;
      paginationEl.style.display = 'none';
      emptyEl.hidden = false;
      renderContext(1);
      return;
    }

    emptyEl.hidden = true;
    paginationEl.style.display = 'flex';

    if (currentView === 'grid') {
      gridEl.hidden = false;
      tableEl.hidden = true;
      renderGrid(pageItems);
    } else {
      gridEl.hidden = true;
      tableEl.hidden = false;
      renderTable(pageItems);
    }

    renderPagination(totalPages);
    renderContext(totalPages);
  }

  function renderGrid(items) {
    gridEl.innerHTML = items.map(r => `
      <div class="resource-card">
        <a class="card-main-link" href="${escapeHtml(r.url)}" target="_blank" rel="noopener">
          <div class="card-header">
            <div class="card-title">${highlight(escapeHtml(r.name), activeFilters.search)}</div>
            <svg class="card-link-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M6.5 3.5h-3v9h9v-3M9.5 2.5h4v4M13 3 7.5 8.5"/></svg>
          </div>
          <div class="card-badges">
            <span class="badge badge-kind">${escapeHtml(kindLabel(r.kind))}</span>
            <span class="badge badge-level">${escapeHtml(r.level)}</span>
            <span class="badge badge-category">${escapeHtml(catLabel(r.category))}</span>
            <span class="badge badge-jurisdiction">${escapeHtml(r.jurisdiction)}</span>
          </div>
          <div class="card-description">${highlight(escapeHtml(r.description), activeFilters.search)}</div>
        </a>
        <div class="card-footer">
          <div class="card-tags">
            ${(r.tags || []).slice(0, 4).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}
          </div>
          <div class="card-actions">
            ${likeBtnHtml(r)}
            <a class="card-report" href="report?resource_name=${encodeURIComponent(r.name)}&current_url=${encodeURIComponent(r.url)}" title="Report this link as broken">Report</a>
          </div>
        </div>
      </div>
    `).join('');
  }

  function renderTable(items) {
    tableEl.innerHTML = `
      <table class="resources-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Jurisdiction</th>
            <th>Category</th>
            <th>Level</th>
            <th>Description</th>
            <th>Likes</th>
            <th><span class="sr-only">Report</span></th>
          </tr>
        </thead>
        <tbody>
          ${items.map(r => `
            <tr>
              <td class="table-name">
                <a href="${escapeHtml(r.url)}" target="_blank" rel="noopener">
                  ${highlight(escapeHtml(r.name), activeFilters.search)}
                </a>
              </td>
              <td>${escapeHtml(r.jurisdiction)}</td>
              <td>${escapeHtml(catLabel(r.category))}</td>
              <td>${escapeHtml(r.level)}</td>
              <td>${highlight(escapeHtml(r.description), activeFilters.search)}</td>
              <td class="table-likes">${likeBtnHtml(r)}</td>
              <td>
                <a class="table-report" href="report?resource_name=${encodeURIComponent(r.name)}&current_url=${encodeURIComponent(r.url)}" title="Report this link as broken">Report</a>
              </td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
  }

  function renderPagination(totalPages) {
    if (totalPages <= 1) {
      paginationEl.innerHTML = '';
      return;
    }

    const maxVisible = 5;
    let startPage = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    let endPage = Math.min(totalPages, startPage + maxVisible - 1);
    if (endPage - startPage < maxVisible - 1) {
      startPage = Math.max(1, endPage - maxVisible + 1);
    }

    let html = '';
    html += `<button class="page-btn" ${currentPage === 1 ? 'disabled' : ''} data-page="${currentPage - 1}">← Prev</button>`;

    if (startPage > 1) {
      html += `<button class="page-btn" data-page="1">1</button>`;
      if (startPage > 2) html += `<span class="page-ellipsis">…</span>`;
    }

    for (let i = startPage; i <= endPage; i++) {
      html += `<button class="page-btn ${i === currentPage ? 'active' : ''}" data-page="${i}" ${i === currentPage ? 'aria-current="page"' : ''}>${i}</button>`;
    }

    if (endPage < totalPages) {
      if (endPage < totalPages - 1) html += `<span class="page-ellipsis">…</span>`;
      html += `<button class="page-btn" data-page="${totalPages}">${totalPages}</button>`;
    }

    html += `<button class="page-btn" ${currentPage === totalPages ? 'disabled' : ''} data-page="${currentPage + 1}">Next →</button>`;

    paginationEl.innerHTML = html;

    paginationEl.querySelectorAll('button[data-page]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = parseInt(btn.dataset.page, 10);
        if (!isNaN(p) && p !== currentPage) {
          currentPage = p;
          renderResults();
          writeStateToUrl();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      });
    });
  }

  // ---- Likes: sorting ----

  // Sort dropdown values: random (default), legacy field sorts, likes-<window>.
  let likesSortToken = 0;
  const topData = {}; // window -> ranked [{url, count}] once loaded

  function ensureTop(win) {
    if (!topCache[win]) {
      topCache[win] = fetch(`api/likes/top?window=${encodeURIComponent(win)}&limit=500`)
        .then(r => (r.ok ? r.json() : { items: [] }))
        .then(d => {
          topData[win] = (d.items || []).map(it => ({ url: it.url, count: it.count }));
          return topData[win];
        })
        .catch(() => []);
    }
    return topCache[win];
  }

  function sortResources(arr, sortVal) {
    if (sortVal === 'random') {
      weightedShuffle(arr);
      return;
    }
    if (sortVal.startsWith('likes-')) {
      const win = sortVal.slice(6);
      if (!topData[win]) {
        const myToken = ++likesSortToken;
        ensureTop(win).then(items => {
          // Re-apply once ranking arrives — only if this sort is still active
          // and no newer likes-sort selection superseded it.
          if (items.length && sortSelect.value === sortVal && likesSortToken === myToken) {
            applyFilters();
          }
        });
      }
      const counts = new Map((topData[win] || []).map(i => [i.url, i.count]));
      arr.sort((a, b) =>
        (counts.get(b.url) || 0) - (counts.get(a.url) || 0) ||
        (a.name || '').localeCompare(b.name || '')
      );
      return;
    }
    const idx = sortVal.lastIndexOf('-');
    const field = sortVal.slice(0, idx);
    const sortOrder = sortVal.slice(idx + 1) === 'asc' ? 'asc' : 'desc';
    const valueOf = (r) => {
      if (field === 'date') return r.dateAdded ? String(r.dateAdded) : null;
      const raw = r[field];
      return raw == null || raw === '' ? null : String(raw).toLowerCase();
    };
    arr.sort((a, b) =>
      compareNullableValues(valueOf(a), valueOf(b), (left, right) => left.localeCompare(right), sortOrder)
    );
  }

  // Weighted-random ordering (Efraimidis–Spirakis): P(first) ∝ weight,
  // weight = 1 + all-time likes. Deterministic per visit seed + weights, so
  // pagination and filtering don't reshuffle; each new visit reshuffles.
  function sessionSeed() {
    let s = sessionStorage.getItem(SEED_KEY);
    if (!s) {
      s = String(crypto.getRandomValues(new Uint32Array(1))[0]);
      sessionStorage.setItem(SEED_KEY, s);
    }
    return s;
  }

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function weightedShuffle(arr) {
    const seed = sessionSeed();
    const scored = arr.map(r => {
      const w = 1 + (likeCounts[r.url] || 0);
      const u = mulberry32(fnv1a(`${seed}|${r.url}`))();
      return { r, key: Math.pow(u, 1 / w) };
    });
    scored.sort((a, b) => b.key - a.key);
    for (let i = 0; i < arr.length; i++) arr[i] = scored[i].r;
  }

  // ---- Likes: voting ----

  function readCooldowns() {
    try { return JSON.parse(localStorage.getItem(COOLDOWN_KEY) || '{}'); }
    catch { return {}; }
  }

  function saveCooldowns() {
    try { localStorage.setItem(COOLDOWN_KEY, JSON.stringify(cooldowns)); } catch { /* private mode */ }
  }

  function isLiked(url) {
    return Number(cooldowns[url]) > Date.now();
  }

  const HEART_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 13.8C4.6 11.4 2 9 2 6.3 2 4.4 3.5 3 5.3 3c1.1 0 2.1.5 2.7 1.4C8.6 3.5 9.6 3 10.7 3 12.5 3 14 4.4 14 6.3c0 2.7-2.6 5.1-6 7.5Z"/></svg>';

  function likeBtnHtml(r) {
    const liked = isLiked(r.url);
    return `<button type="button" class="like-btn${liked ? ' liked' : ''}" data-url="${escapeHtml(r.url)}"` +
      ` aria-pressed="${liked}" aria-label="Like ${escapeHtml(r.name)}"` +
      ` title="${liked ? 'You liked this — thanks!' : 'Like this resource'}">` +
      `${HEART_SVG}<span class="like-count">Like</span></button>`;
  }

  function paintLikeButtons(url, pulse) {
    document.querySelectorAll('.like-btn').forEach(btn => {
      if (btn.dataset.url !== url) return;
      const liked = isLiked(url);
      btn.classList.remove('busy');
      btn.classList.toggle('liked', liked);
      btn.setAttribute('aria-pressed', String(liked));
      btn.title = liked ? 'You liked this — thanks!' : 'Like this resource';
      if (pulse) {
        btn.classList.remove('pulse');
        void btn.offsetWidth; // restart animation
        btn.classList.add('pulse');
      }
    });
  }

  let toastEl;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove('show'), 4000);
  }

  async function likeResource(btn) {
    const url = btn.dataset.url;
    if (btn.classList.contains('busy')) return;
    if (isLiked(url)) {
      const hrs = Math.max(1, Math.round((cooldowns[url] - Date.now()) / 3600000));
      toast(`You already liked this — again in ~${hrs}h`);
      return;
    }
    btn.classList.add('busy');

    const prev = likeCounts[url] || 0;
    likeCounts[url] = prev + 1; // optimistic
    paintLikeButtons(url);

    try {
      const res = await fetch('api/likes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.ok) {
        likeCounts[url] = d.count;
        cooldowns[url] = d.nextEligibleAt;
        saveCooldowns();
        paintLikeButtons(url, true);
        acTrack('like_resource', { item_name: (btn.getAttribute('aria-label') || '').replace(/^Like /, '').slice(0, 100) });
      } else if (d.error === 'cooldown' && d.nextEligibleAt) {
        likeCounts[url] = prev;
        cooldowns[url] = d.nextEligibleAt;
        saveCooldowns();
        paintLikeButtons(url);
        toast('Already counted — you liked this just now');
      } else {
        likeCounts[url] = prev;
        paintLikeButtons(url);
        toast(d.error === 'rate_limited'
          ? 'Too many likes right now — try again in a bit'
          : 'Could not save your like — please try again');
      }
    } catch {
      likeCounts[url] = prev;
      paintLikeButtons(url);
      toast('Could not save your like — check your connection');
    }
  }

  function onResultsClick(e) {
    const btn = e.target.closest('.like-btn');
    if (btn) {
      e.preventDefault();
      likeResource(btn);
      return;
    }
    const cardLink = e.target.closest('a.card-main-link');
    if (cardLink) {
      const name = cardLink.querySelector('.card-title');
      acTrack('select_resource', { source: 'grid', item_name: (name ? name.textContent : '').trim().slice(0, 100) });
      return;
    }
    const tableLink = e.target.closest('.table-name a');
    if (tableLink) {
      acTrack('select_resource', { source: 'table', item_name: tableLink.textContent.trim().slice(0, 100) });
      return;
    }
    const tItem = e.target.closest('.trending-item');
    if (tItem) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      acTrack('select_resource', { source: 'trending', item_name: (tItem.querySelector('.trending-name')?.textContent || '').trim().slice(0, 100) });
      filterToResource(tItem.dataset.url);
    }
  }

  gridEl.addEventListener('click', onResultsClick);
  tableEl.addEventListener('click', onResultsClick);
  trendingItemsEl.addEventListener('click', onResultsClick);

  function filterToResource(url) {
    const r = allResources.find(x => x.url === url);
    if (!r) return;
    activeFilters.kind.clear();
    activeFilters.level.clear();
    activeFilters.category.clear();
    activeFilters.region.clear();
    document.querySelectorAll('.filter-checkboxes input[type="checkbox"]').forEach(cb => {
      cb.checked = false;
    });
    activeFilters.search = r.name.toLowerCase();
    searchInput.value = r.name;
    searchClear.classList.add('visible');
    currentPage = 1;
    applyFilters();
    document.querySelector('.results-header').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ---- Trending strip ----

  // Resource of the day — deterministic per UTC day, same for every visitor.
  // Dismissible: hides until the next UTC day (localStorage, private-mode safe).
  function initDaily() {
    const DAILY_HIDE_KEY = 'ac-daily-hidden-day';
    const dailyEl = document.getElementById('daily');
    const bodyEl = document.getElementById('daily-body');
    if (!dailyEl || !bodyEl || !allResources.length) return;

    let hiddenDay = null;
    try { hiddenDay = parseInt(localStorage.getItem(DAILY_HIDE_KEY), 10) || null; } catch { /* private mode */ }
    const today = Math.floor(Date.now() / 86400e3);
    if (hiddenDay === today) return;

    const pool = allResources.filter(r => r.description);
    if (!pool.length) return;
    const r = pool[today % pool.length];
    bodyEl.innerHTML =
      '<a class="daily-name" href="' + escapeHtml(r.url) + '" target="_blank" rel="noopener">' + escapeHtml(r.name) + '</a>' +
      '<span class="daily-meta">' + escapeHtml(catLabel(r.category)) + ' \u00b7 ' + escapeHtml(r.jurisdiction) + '</span>' +
      '<span class="daily-desc">' + escapeHtml(r.description) + '</span>' +
      '<span class="daily-actions">' + likeBtnHtml(r) +
      '<a class="card-report" href="report?resource_name=' + encodeURIComponent(r.name) +
      '&current_url=' + encodeURIComponent(r.url) + '">Report<span class="sr-only"> ' + escapeHtml(r.name) + '</span></a></span>';

    document.getElementById('daily-hide')?.addEventListener('click', () => {
      dailyEl.hidden = true;
      try { localStorage.setItem(DAILY_HIDE_KEY, String(today)); } catch { /* private mode */ }
    });

    bodyEl.addEventListener('click', (e) => {
      const like = e.target.closest('.like-btn');
      if (like) { e.preventDefault(); likeResource(like); return; }
      const nameLink = e.target.closest('.daily-name');
      if (nameLink && !e.defaultPrevented) {
        acTrack('select_resource', { source: 'daily', item_name: nameLink.textContent.trim().slice(0, 100) });
      }
    });

    dailyEl.hidden = false;
  }

  function initTrending() {
    trendingTabs.forEach(tab => {
      tab.addEventListener('click', () => setTrendingWindow(tab.dataset.window));
    });
    loadTrending(true);
  }

  function setTrendingWindow(win) {
    if (win === trendingWindow) return;
    trendingWindow = win;
    acTrack('trending_window', { window: win });
    trendingTabs.forEach(t => {
      const active = t.dataset.window === win;
      t.classList.toggle('active', active);
      t.setAttribute('aria-pressed', String(active));
    });
    loadTrending();
  }

  function loadTrending(initial = false) {
    if (!initial) {
      trendingItemsEl.innerHTML =
        '<div class="trend-skel"></div><div class="trend-skel"></div><div class="trend-skel"></div>' +
        '<div class="trend-skel"></div><div class="trend-skel"></div><div class="trend-skel"></div>';
    }
    ensureTop(trendingWindow).then(() => {
      if (document.querySelector(`.trending-tab[data-window="${trendingWindow}"]`)?.classList.contains('active')) {
        renderTrending();
      }
    });
  }

  function renderTrending() {
    // Only count items that still exist in the catalogue: a like on a removed URL
    // must not keep an empty strip on the page.
    const rows = (topData[trendingWindow] || [])
      .slice(0, 6)
      .map((it) => {
        const r = allResources.find((x) => x.url === it.url);
        return r ? { it, r } : null;
      })
      .filter(Boolean);

    // Below the threshold on first load: do not show an empty/sparse strip at all.
    // Once the strip has been shown, a thin window keeps its tabs and explains itself.
    if (rows.length < TRENDING_MIN_ITEMS && !trendingShown) {
      trendingEl.hidden = true;
      return;
    }
    trendingEl.hidden = false;
    trendingShown = true;

    if (!rows.length) {
      const label = { hour: 'in the past hour', day: 'today', month: 'this month', all: 'yet' }[trendingWindow];
      trendingItemsEl.innerHTML =
        `<p class="trending-empty">No likes ${label}. Explore below and heart what you find useful.</p>`;
      return;
    }
    trendingItemsEl.innerHTML = rows.map(({ it, r }, i) => {
      return `<a class="trending-item" href="?q=${encodeURIComponent(r.name)}" data-url="${escapeHtml(it.url)}"` +
        ` title="Show ${escapeHtml(r.name)} in the directory">` +
        `<span class="trending-rank">${i + 1}</span>` +
        `<span class="trending-main">` +
        `<span class="trending-name">${highlight(escapeHtml(r.name), '')}</span>` +
        `<span class="trending-meta">${escapeHtml(r.jurisdiction)}</span>` +
        `</span></a>`;
    }).join('');
  }

  // Helpers
  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  }

  function highlight(text, query) {
    if (!query) return text;
    const re = new RegExp('(' + escapeRegExp(query) + ')', 'gi');
    return text.replace(re, '<mark class="hl">$1</mark>');
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
})();
