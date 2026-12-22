import { CSS_PX_PER_MM } from './layoutEngine.js';
import { InfiniteTable } from './infiniteTable.js';
import { InspectModal } from './inspectModal.js';

const SCALE_STORAGE_KEY = 'moms_collectible_px_per_mm';
const CAL_MIN_PX_PER_MM = 2.4;
const CAL_MAX_PX_PER_MM = 6.0;
const CARD_WIDTH_MM = 85.6;
const CARD_HEIGHT_MM = 54.0;

const viewportEl = document.getElementById('table-viewport');
const layerEl = document.getElementById('specimen-layer');
const napEl = document.getElementById('velvet-nap');
const hintEl = document.getElementById('table-hint');
const emptyStateEl = document.getElementById('empty-state');
const titleEl = document.getElementById('collection-title');
const subtitleEl = document.getElementById('collection-subtitle');
const filterNavEl = document.getElementById('category-filter');

// Calibration popover elements
const calPopoverEl = document.getElementById('scale-cal-popover');
const calBackdropEl = document.getElementById('scale-cal-backdrop');
const calCloseXEl = document.getElementById('cal-close-x');
const calCardPreviewEl = document.getElementById('cal-card-preview');
const calSliderEl = document.getElementById('cal-slider');
const calReadoutEl = document.getElementById('cal-readout');
const calResetBtnEl = document.getElementById('cal-reset-btn');
const calDoneBtnEl = document.getElementById('cal-done-btn');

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

const desktopMq = window.matchMedia('(hover: hover) and (pointer: fine)');
const isDesktop = () => desktopMq.matches && window.innerWidth >= 900;

function readSavedPxPerMm() {
  try {
    const raw = localStorage.getItem(SCALE_STORAGE_KEY);
    if (!raw) return null;
    const val = Number(raw);
    if (Number.isFinite(val) && val >= CAL_MIN_PX_PER_MM && val <= CAL_MAX_PX_PER_MM) {
      return val;
    }
  } catch {}
  return null;
}

function savePxPerMm(val) {
  try {
    if (val == null) {
      localStorage.removeItem(SCALE_STORAGE_KEY);
    } else {
      localStorage.setItem(SCALE_STORAGE_KEY, val.toFixed(4));
    }
  } catch {}
}

let savedCustomPxPerMm = readSavedPxPerMm();
let calibratedPxPerMm = savedCustomPxPerMm ?? CSS_PX_PER_MM;
let calOpen = false;

const getDesktopPxPerMm = () => (isDesktop() ? calibratedPxPerMm : null);

let allItems = [];
let activeCategory = 'all';
let catalogRunId = null;
let filterBtns = [];
let countEl = null;
let scaleCalBtn = null;

const table = new InfiniteTable({
  layerEl,
  napEl,
  hintEl,
  edgeCues,
  getPxPerMm: getDesktopPxPerMm,
  onSelect: (item, rect) => {
    modal.open(item, rect);
  },
});

const modal = new InspectModal({
  viewportEl,
  table,
  getDesktopPxPerMm,
});

function updateCalPreview() {
  if (calCardPreviewEl) {
    calCardPreviewEl.style.width = `${(CARD_WIDTH_MM * calibratedPxPerMm).toFixed(1)}px`;
    calCardPreviewEl.style.height = `${(CARD_HEIGHT_MM * calibratedPxPerMm).toFixed(1)}px`;
  }
  if (calSliderEl) {
    calSliderEl.value = calibratedPxPerMm.toFixed(2);
  }
  if (calReadoutEl) {
    const dpi = Math.round(calibratedPxPerMm * 25.4);
    calReadoutEl.textContent = `${dpi} DPI · ${calibratedPxPerMm.toFixed(2)} px/mm`;
  }
  if (scaleCalBtn) {
    scaleCalBtn.classList.toggle('is-calibrated', savedCustomPxPerMm != null);
    scaleCalBtn.title = `当前桌面 1:1 比例：${Math.round(calibratedPxPerMm * 25.4)} DPI (${calibratedPxPerMm.toFixed(2)} px/mm)，点击校准`;
  }
}

function openCalPopover() {
  if (!calPopoverEl || !isDesktop()) return;
  calOpen = true;
  updateCalPreview();
  calPopoverEl.hidden = false;
  table.setPaused(true);
  calSliderEl?.focus();
}

function closeCalPopover() {
  if (!calPopoverEl || !calOpen) return;
  calOpen = false;
  calPopoverEl.hidden = true;
  if (!modal.isOpen) {
    table.setPaused(false);
  }
  scaleCalBtn?.focus({ preventScroll: true });
}

function applyCalibratedScale(val, persist = true) {
  const clamped = Math.min(CAL_MAX_PX_PER_MM, Math.max(CAL_MIN_PX_PER_MM, Number(val)));
  if (!Number.isFinite(clamped)) return;
  calibratedPxPerMm = clamped;
  savedCustomPxPerMm = persist ? clamped : null;
  if (persist) {
    savePxPerMm(clamped);
  } else {
    savePxPerMm(null);
  }
  updateCalPreview();
  table.refreshScale();
  modal.refreshScale();
}

calSliderEl?.addEventListener('input', (e) => {
  applyCalibratedScale(e.target.value, true);
});
calResetBtnEl?.addEventListener('click', () => {
  applyCalibratedScale(CSS_PX_PER_MM, false);
});
calDoneBtnEl?.addEventListener('click', closeCalPopover);
calCloseXEl?.addEventListener('click', closeCalPopover);
calBackdropEl?.addEventListener('click', closeCalPopover);
window.addEventListener('keydown', (e) => {
  if (calOpen && e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeCalPopover();
  }
}, true);

function syncDesktopCalVisibility() {
  if (scaleCalBtn) {
    scaleCalBtn.hidden = !isDesktop();
  }
  if (!isDesktop() && calOpen) {
    closeCalPopover();
  }
  if (modal.isOpen) {
    modal.refreshScale();
  }
}
window.addEventListener('resize', syncDesktopCalVisibility);
if (typeof desktopMq.addEventListener === 'function') {
  desktopMq.addEventListener('change', syncDesktopCalVisibility);
}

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

  scaleCalBtn = document.createElement('button');
  scaleCalBtn.id = 'scale-cal-btn';
  scaleCalBtn.type = 'button';
  scaleCalBtn.className = 'scale-cal-trigger';
  scaleCalBtn.textContent = '1:1';
  scaleCalBtn.setAttribute('aria-haspopup', 'dialog');
  scaleCalBtn.hidden = !isDesktop();
  scaleCalBtn.addEventListener('click', () => {
    if (calOpen) {
      closeCalPopover();
    } else {
      openCalPopover();
    }
  });
  filterNavEl.appendChild(scaleCalBtn);
  updateCalPreview();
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
