import { InfiniteTable } from './infiniteTable.js';
import { InspectModal } from './inspectModal.js';

const viewportEl = document.getElementById('table-viewport');
const layerEl = document.getElementById('specimen-layer');
const napEl = document.getElementById('velvet-nap');
const hintEl = document.getElementById('table-hint');
const emptyStateEl = document.getElementById('empty-state');
const titleEl = document.getElementById('collection-title');
const subtitleEl = document.getElementById('collection-subtitle');
const filterNavEl = document.getElementById('category-filter');

const edgeCues = {
  left: document.getElementById('edge-cue-left'),
  right: document.getElementById('edge-cue-right'),
  top: document.getElementById('edge-cue-top'),
  bottom: document.getElementById('edge-cue-bottom'),
};

const CATEGORY_META = [
  { key: 'all', label: '全部' },
  { key: 'cover', label: '封片邮折' },
  { key: 'stamp', label: '邮票剪片' },
  { key: 'cinderella', label: '公益贴花' },
  { key: 'coin', label: '钱币' },
];

let allItems = [];
let activeCategory = 'all';
let catalogRunId = null;
let filterBtns = [];
let countEl = null;

const table = new InfiniteTable({
  layerEl,
  napEl,
  hintEl,
  edgeCues,
  onSelect: (item, rect) => {
    modal.open(item, rect);
  },
});

const modal = new InspectModal({
  viewportEl,
  table,
});

function buildFilterBar(items) {
  if (!filterNavEl) return;
  const counts = new Map();
  for (const item of items) {
    counts.set(item.category, (counts.get(item.category) || 0) + 1);
  }

  filterNavEl.innerHTML = '';
  filterBtns = [];

  for (const cat of CATEGORY_META) {
    if (cat.key !== 'all' && !counts.get(cat.key)) continue;
    const btn = document.createElement('button');
    btn.id = `filter-${cat.key}`;
    btn.type = 'button';
    btn.className = 'filter-btn';
    btn.dataset.category = cat.key;
    btn.textContent = cat.label;
    btn.addEventListener('click', () => {
      if (modal.isOpen) modal.close();
      applyFilter(cat.key);
    });
    filterNavEl.appendChild(btn);
    filterBtns.push(btn);
  }

  countEl = document.createElement('span');
  countEl.id = 'collection-count';
  countEl.className = 'collection-count';
  countEl.setAttribute('aria-live', 'polite');
  filterNavEl.appendChild(countEl);
}

function applyFilter(category) {
  activeCategory = category;
  for (const btn of filterBtns) {
    const selected = btn.dataset.category === category;
    btn.classList.toggle('is-active', selected);
    btn.setAttribute('aria-pressed', String(selected));
  }

  const filtered =
    category === 'all'
      ? allItems
      : allItems.filter((item) => item.category === category);

  if (countEl) {
    const runSuffix = catalogRunId && catalogRunId !== 'unknown' ? ` · ${catalogRunId}` : '';
    countEl.textContent = `${filtered.length} 件${runSuffix}`;
  }

  if (emptyStateEl) {
    emptyStateEl.hidden = filtered.length > 0;
  }

  table.setItems(filtered);
  modal.setItems(filtered);
}

async function fetchCollectionManifest() {
  const candidates = ['/api/collection', '/api/collection.json'];
  let lastErr;
  for (const url of candidates) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status} (${url})`);
        continue;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        lastErr = new Error(`Unexpected HTML response (${url})`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Failed to load collection manifest');
}

async function bootstrap() {
  try {
    const data = await fetchCollectionManifest();
    if (data.title && titleEl) titleEl.textContent = data.title;
    if (data.subtitle && subtitleEl) subtitleEl.textContent = data.subtitle;
    catalogRunId = data.catalogVersion?.runId || null;

    allItems = Array.isArray(data.items) ? data.items : [];
    modal.setAllItems(allItems);
    buildFilterBar(allItems);
    applyFilter(activeCategory);
    table.start();
  } catch (err) {
    console.error('Failed to load collection:', err);
    if (emptyStateEl) {
      emptyStateEl.hidden = false;
      const titleNode = emptyStateEl.querySelector('.empty-state-title');
      if (titleNode) titleNode.textContent = '藏品目录加载失败';
    }
  }
}

bootstrap();
