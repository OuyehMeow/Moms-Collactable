import test from 'node:test';
import assert from 'node:assert/strict';
import { CSS_PX_PER_MM, computeLayout, wrapDelta } from '../public/js/layoutEngine.js';

test('wrapDelta returns shortest signed distance in [-period/2, +period/2)', () => {
  const period = 1000;
  assert.equal(wrapDelta(0, 0, period), 0);
  assert.equal(wrapDelta(100, 0, period), 100);
  assert.equal(wrapDelta(900, 0, period), -100);
  assert.equal(wrapDelta(-900, 0, period), 100);
  assert.equal(wrapDelta(500, 0, period), -500);
  assert.equal(wrapDelta(499, 0, period), 499);
  assert.equal(wrapDelta(1250, 200, period), 50);
  assert.equal(wrapDelta(-1200, 0, period), -200);
});

test('computeLayout preserves exact relative physical mm-to-px proportions', () => {
  const items = [
    { id: 'dollar', category: 'coin', dimensionsMm: { diameter: 39, thickness: 2.4 } },
    { id: 'fen', category: 'coin', dimensionsMm: { diameter: 18, thickness: 1.35 } },
    { id: 'sheet', category: 'stamp', dimensionsMm: { width: 64, height: 46, thickness: 0.18 } },
    { id: 'penny', category: 'stamp', dimensionsMm: { width: 22, height: 26, thickness: 0.12 } },
  ];

  const layout = computeLayout(items, 1440, 900);
  const byId = new Map(layout.positions.map((p) => [p.item.id, p]));

  const dollar = byId.get('dollar');
  const fen = byId.get('fen');
  const sheet = byId.get('sheet');
  const penny = byId.get('penny');

  assert.equal(layout.mode, 'grid');
  assert.ok(Math.abs(dollar.widthPx / fen.widthPx - 39 / 18) < 1e-6);
  assert.ok(Math.abs(dollar.heightPx / fen.heightPx - 39 / 18) < 1e-6);
  assert.ok(Math.abs(sheet.widthPx / penny.widthPx - 64 / 22) < 1e-6);
  assert.ok(Math.abs(sheet.heightPx / penny.heightPx - 46 / 26) < 1e-6);
  assert.ok(Math.abs(sheet.widthPx / dollar.widthPx - 64 / 39) < 1e-6);
});

test('computeLayout centers a partial last row symmetrically', () => {
  const items = Array.from({ length: 11 }, (_, i) => ({
    id: `c-${i}`,
    category: 'coin',
    dimensionsMm: { diameter: 30, thickness: 2 },
  }));
  const layout = computeLayout(items, 1280, 720);
  const lastRowItems = layout.positions.filter((p) => p.row === layout.rows - 1);
  assert.ok(lastRowItems.length > 0 && lastRowItems.length < layout.cols);
  const meanX = lastRowItems.reduce((sum, p) => sum + p.x, 0) / lastRowItems.length;
  assert.ok(Math.abs(meanX) < 1e-6, `Expected centered last row, got meanX=${meanX}`);
});

test('computeLayout guarantees seam safety for 35-item infinite tabletop', () => {
  const items = Array.from({ length: 35 }, (_, i) => ({
    id: `s-${i}`,
    category: i % 2 === 0 ? 'coin' : 'stamp',
    dimensionsMm:
      i === 0
        ? { width: 64, height: 46, thickness: 0.18 }
        : { diameter: 39, thickness: 2.4 },
  }));

  const viewportW = 1440;
  const viewportH = 900;
  const layout = computeLayout(items, viewportW, viewportH);

  assert.equal(layout.cols, 7);
  assert.equal(layout.rows, 5);
  assert.equal(layout.canPanX, true);
  assert.equal(layout.canPanY, true);
  assert.ok(layout.periodX >= viewportW + layout.maxW + 48);
  assert.ok(layout.periodY >= viewportH + layout.maxH + 48);
});

test('computeLayout shelf-packs heterogeneous 185-item real scans with zero overlap and seam safety', () => {
  const items = [];
  // 38 single stamps (~26x40mm)
  for (let i = 0; i < 38; i += 1) {
    items.push({ id: `st-${i}`, catalogNo: `ST-${i}`, category: 'stamp', dimensionsMm: { width: 26, height: 40 } });
  }
  // 143 covers (~165x95mm)
  for (let i = 0; i < 143; i += 1) {
    items.push({ id: `cv-${i}`, catalogNo: `CV-${i}`, category: 'cover', dimensionsMm: { width: 165, height: 95 } });
  }
  // 4 huge sheets/folders (up to 580x269mm)
  items.push({ id: 'lg-1', catalogNo: 'LG-1', category: 'cover', dimensionsMm: { width: 580.4, height: 268.7 } });
  items.push({ id: 'lg-2', catalogNo: 'LG-2', category: 'cover', dimensionsMm: { width: 203.3, height: 476.9 } });
  items.push({ id: 'lg-3', catalogNo: 'LG-3', category: 'cover', dimensionsMm: { width: 417.4, height: 210.8 } });
  items.push({ id: 'lg-4', catalogNo: 'LG-4', category: 'cinderella', dimensionsMm: { width: 199.4, height: 285.9 } });

  const viewportW = 1440;
  const viewportH = 900;
  const layout = computeLayout(items, viewportW, viewportH);

  assert.equal(layout.mode, 'shelf');
  assert.equal(layout.positions.length, 185);
  assert.equal(layout.canPanX, true);
  assert.equal(layout.canPanY, true);
  assert.ok(layout.periodX >= viewportW + layout.maxW + 48);
  assert.ok(layout.periodY >= viewportH + layout.maxH + 48);

  // Exact relative mm proportionality preserved across smallest stamp and largest sheet
  const byId = new Map(layout.positions.map((p) => [p.item.id, p]));
  const st = byId.get('st-0');
  const lg = byId.get('lg-1');
  assert.ok(Math.abs(lg.widthPx / st.widthPx - 580.4 / 26) < 1e-6);

  // Zero bounding-box overlap between any pair of items on every shelf
  const byRow = new Map();
  for (const p of layout.positions) {
    if (!byRow.has(p.row)) byRow.set(p.row, []);
    byRow.get(p.row).push(p);
  }
  for (const [row, rowItems] of byRow.entries()) {
    rowItems.sort((a, b) => a.x - b.x);
    for (let i = 1; i < rowItems.length; i += 1) {
      const prev = rowItems[i - 1];
      const cur = rowItems[i];
      const prevRight = prev.x + prev.widthPx / 2;
      const curLeft = cur.x - cur.widthPx / 2;
      assert.ok(curLeft > prevRight, `Overlap on row ${row}: ${prev.item.id} and ${cur.item.id}`);
    }
  }
});

test('computeLayout handles empty collections safely', () => {
  const layout = computeLayout([], 1440, 900);
  assert.equal(layout.positions.length, 0);
  assert.equal(layout.canPanX, false);
  assert.equal(layout.canPanY, false);
});

test('computeLayout honors exact desktop 1:1 pxPerMm scale with zero overlap and seam safety', () => {
  const items = [
    { id: 'cover-1', catalogNo: 'CV-1', category: 'cover', dimensionsMm: { width: 164.8, height: 93.3 } },
    { id: 'stamp-1', catalogNo: 'ST-1', category: 'stamp', dimensionsMm: { width: 26, height: 40.4 } },
    { id: 'giant-1', catalogNo: 'LG-1', category: 'cover', dimensionsMm: { width: 580.4, height: 268.7 } },
    { id: 'sheet-1', catalogNo: 'SH-1', category: 'cinderella', dimensionsMm: { width: 203.3, height: 476.9 } },
    ...Array.from({ length: 16 }, (_, i) => ({
      id: `cv-${i}`,
      catalogNo: `CV-${i + 2}`,
      category: 'cover',
      dimensionsMm: { width: 165, height: 95 },
    })),
  ];

  const viewportW = 1440;
  const viewportH = 900;
  const layout = computeLayout(items, viewportW, viewportH, { pxPerMm: CSS_PX_PER_MM });
  const byId = new Map(layout.positions.map((p) => [p.item.id, p]));

  assert.equal(layout.mode, 'shelf');
  assert.ok(Math.abs(layout.pxPerMm - CSS_PX_PER_MM) < 1e-9);
  assert.ok(Math.abs(byId.get('cover-1').widthPx - 164.8 * CSS_PX_PER_MM) < 1e-6);
  assert.ok(Math.abs(byId.get('stamp-1').widthPx - 26 * CSS_PX_PER_MM) < 1e-6);
  assert.ok(Math.abs(byId.get('giant-1').widthPx - 580.4 * CSS_PX_PER_MM) < 1e-6);
  assert.ok(Math.abs(byId.get('sheet-1').heightPx - 476.9 * CSS_PX_PER_MM) < 1e-6);
  assert.ok(layout.periodX >= viewportW + layout.maxW + 48);
  assert.ok(layout.periodY >= viewportH + layout.maxH + 48);

  const byRow = new Map();
  for (const p of layout.positions) {
    if (!byRow.has(p.row)) byRow.set(p.row, []);
    byRow.get(p.row).push(p);
  }
  for (const [row, rowItems] of byRow.entries()) {
    rowItems.sort((a, b) => a.x - b.x);
    for (let i = 1; i < rowItems.length; i += 1) {
      const prev = rowItems[i - 1];
      const cur = rowItems[i];
      assert.ok(
        cur.x - cur.widthPx / 2 > prev.x + prev.widthPx / 2,
        `Overlap on row ${row}: ${prev.item.id} and ${cur.item.id}`
      );
    }
  }
});
