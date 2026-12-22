/**
 * Pure top-down layout & toroidal wrap engine (unit-testable in Node.js).
 * Preserves exact relative physical dimensions (mm -> px via uniform pxPerMm)
 * and guarantees offscreen wrap seams with zero spherical distortion.
 *
 * Supports two orderly placement modes:
 *   1. Uniform Museum Grid (when specimen sizes are homogeneous, e.g. coins & single stamps)
 *   2. Orderly Museum Shelf Packing (when sizes vary widely, e.g. 26mm stamps to 580mm sheets)
 */

/** Standard CSS reference millimeter density (96 CSS px per inch / 25.4 mm). */
export const CSS_PX_PER_MM = 96 / 25.4;

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Shortest signed toroidal distance from `cam` to `coord` under modulus `period`.
 * Always maps into [-period / 2, +period / 2).
 */
export function wrapDelta(coord, cam, period) {
  if (!Number.isFinite(period) || period <= 0) {
    return coord - cam;
  }
  const half = period / 2;
  let d = (coord - cam + half) % period;
  if (d < 0) d += period;
  return d - half;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * Compute uniform physical scale, balanced orderly placement, and seam-safe wrap periods.
 * Pass `options.pxPerMm` (or `options.trueScale: true`) for desktop 1:1 real-world sizing.
 */
export function computeLayout(items, viewportW, viewportH, options = {}) {
  const safeW = Math.max(320, viewportW || 1440);
  const safeH = Math.max(320, viewportH || 900);
  const count = Array.isArray(items) ? items.length : 0;

  if (count === 0) {
    return {
      mode: 'grid',
      pxPerMm: options.pxPerMm > 0 ? options.pxPerMm : options.trueScale ? CSS_PX_PER_MM : 4,
      cols: 0,
      rows: 0,
      cellW: 0,
      cellH: 0,
      maxW: 0,
      maxH: 0,
      worldW: safeW,
      worldH: safeH,
      periodX: safeW,
      periodY: safeH,
      canPanX: false,
      canPanY: false,
      positions: [],
    };
  }

  // Extract physical mm dimensions first so we pick a single uniform pxPerMm for the whole table
  const rawDims = items.map((item) => {
    const dim = item.dimensionsMm || {};
    const wMm =
      typeof dim.diameter === 'number' && dim.diameter > 0
        ? dim.diameter
        : Number(dim.width) > 0
          ? Number(dim.width)
          : 30;
    const hMm =
      typeof dim.diameter === 'number' && dim.diameter > 0
        ? dim.diameter
        : Number(dim.height) > 0
          ? Number(dim.height)
          : 30;
    const tMm =
      Number(dim.thickness) > 0
        ? Number(dim.thickness)
        : item.category === 'coin'
          ? 2.0
          : item.category === 'cover'
            ? 0.42
            : 0.14;
    return { item, wMm, hMm, tMm };
  });

  const medianMaxMm = median(rawDims.map((d) => Math.max(d.wMm, d.hMm)));
  let pxPerMm;
  if (Number.isFinite(options.pxPerMm) && options.pxPerMm > 0) {
    pxPerMm = options.pxPerMm;
  } else if (options.trueScale) {
    pxPerMm = CSS_PX_PER_MM;
  } else {
    pxPerMm =
      medianMaxMm <= 75
        ? clamp(Math.min(safeW, safeH) / 210, 3.4, 4.6)
        : clamp(Math.min(safeW, safeH) / (medianMaxMm * 3.85), 1.05, 2.2);
  }

  const sized = rawDims.map((d) => ({
    item: d.item,
    widthMm: d.wMm,
    heightMm: d.hMm,
    thicknessMm: d.tMm,
    widthPx: d.wMm * pxPerMm,
    heightPx: d.hMm * pxPerMm,
  }));

  const minW = Math.min(...sized.map((s) => s.widthPx));
  const maxW = Math.max(...sized.map((s) => s.widthPx));
  const maxH = Math.max(...sized.map((s) => s.heightPx));
  const minArea = Math.min(...sized.map((s) => s.widthPx * s.heightPx));
  const maxArea = Math.max(...sized.map((s) => s.widthPx * s.heightPx));

  const sizeSpread = maxW / Math.max(1, minW);
  const areaSpread = maxArea / Math.max(1, minArea);
  const useShelfPacking = count > 8 && (sizeSpread > 2.5 || areaSpread > 6);

  if (!useShelfPacking) {
    // Classic Uniform Museum Grid (exact relative mm-to-px sizes)
    const padX = clamp(pxPerMm * 15, 48, 72);
    const padY = clamp(pxPerMm * 15, 48, 72);
    const cellW = Math.round(maxW + padX);
    const cellH = Math.round(maxH + padY);

    const targetAspect = clamp(safeW / safeH, 1.0, 1.9);
    const cols =
      count === 35 && safeW >= 900
        ? 7
        : clamp(Math.ceil(Math.sqrt(count * targetAspect * 0.92)), 2, count);
    const rows = Math.ceil(count / cols);

    const worldW = cols * cellW;
    const worldH = rows * cellH;
    const canPanX = worldW > safeW + 16;
    const canPanY = worldH > safeH + 16;

    const minPeriodX = safeW + maxW + 48;
    const minPeriodY = safeH + maxH + 48;
    const periodX = canPanX ? Math.max(worldW, minPeriodX) : worldW;
    const periodY = canPanY ? Math.max(worldH, minPeriodY) : worldH;
    const scaleX = canPanX && periodX > worldW ? periodX / worldW : 1;
    const scaleY = canPanY && periodY > worldH ? periodY / worldH : 1;

    const positions = [];
    for (let i = 0; i < count; i += 1) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      const isLastRow = r === rows - 1;
      const itemsInRow = isLastRow ? count - r * cols : cols;
      const rowWidth = itemsInRow * cellW;
      const rowStartX = (worldW - rowWidth) / 2;

      const rawX = rowStartX + c * cellW + cellW / 2 - worldW / 2;
      const rawY = r * cellH + cellH / 2 - worldH / 2;

      positions.push({
        ...sized[i],
        row: r,
        col: c,
        x: rawX * scaleX,
        y: rawY * scaleY,
      });
    }

    return {
      mode: 'grid',
      pxPerMm,
      cols,
      rows,
      cellW: cellW * scaleX,
      cellH: cellH * scaleY,
      maxW,
      maxH,
      worldW,
      worldH,
      periodX,
      periodY,
      canPanX,
      canPanY,
      positions,
    };
  }

  // Orderly Museum Shelf Packing (heterogeneous real collections spanning stamps -> sheets)
  // Sort by visual height descending, tie-breaking by catalogNo so series stay adjacent.
  const ordered = [...sized].sort((a, b) => {
    const hDiff = b.heightPx - a.heightPx;
    if (Math.abs(hDiff) > 6) return hDiff;
    return String(a.item.catalogNo || a.item.id).localeCompare(
      String(b.item.catalogNo || b.item.id)
    );
  });

  const gapX = clamp(pxPerMm * 24, 30, 72);
  const gapY = clamp(pxPerMm * 28, 36, 80);
  const outerMarginX = gapX;
  const outerMarginY = gapY;

  const totalArea = ordered.reduce(
    (sum, s) => sum + (s.widthPx + gapX) * (s.heightPx + gapY),
    0
  );
  const targetAspect = 1.55;
  const maxRowCap = Math.max(4800, maxW * 5);
  const targetRowWidth = Math.max(
    maxW + outerMarginX * 2,
    Math.min(Math.max(safeW * 1.45, Math.sqrt(totalArea * targetAspect)), maxRowCap)
  );

  // Pack left-to-right onto clean horizontal shelves
  const shelves = [];
  let currentShelf = { items: [], width: 0, height: 0 };

  for (const s of ordered) {
    const needed = currentShelf.items.length === 0 ? s.widthPx : gapX + s.widthPx;
    if (
      currentShelf.items.length > 0 &&
      currentShelf.width + needed > targetRowWidth - outerMarginX * 2
    ) {
      shelves.push(currentShelf);
      currentShelf = { items: [], width: 0, height: 0 };
    }
    const addX = currentShelf.items.length === 0 ? s.widthPx : gapX + s.widthPx;
    currentShelf.items.push(s);
    currentShelf.width += addX;
    currentShelf.height = Math.max(currentShelf.height, s.heightPx);
  }
  if (currentShelf.items.length > 0) shelves.push(currentShelf);

  const maxShelfW = Math.max(...shelves.map((sh) => sh.width));
  const worldW = Math.ceil(maxShelfW + outerMarginX * 2);
  const sumShelfH = shelves.reduce((sum, sh) => sum + sh.height, 0);
  const worldH = Math.ceil(sumShelfH + Math.max(0, shelves.length - 1) * gapY + outerMarginY * 2);

  const canPanX = worldW > safeW + 16;
  const canPanY = worldH > safeH + 16;

  // Seam-safety guard: keep wrap period strictly >= viewport + largest object + 48px
  const minPeriodX = safeW + maxW + 48;
  const minPeriodY = safeH + maxH + 48;
  const periodX = canPanX ? Math.max(worldW, minPeriodX) : worldW;
  const periodY = canPanY ? Math.max(worldH, minPeriodY) : worldH;
  const scaleX = canPanX && periodX > worldW ? periodX / worldW : 1;
  const scaleY = canPanY && periodY > worldH ? periodY / worldH : 1;

  // Center shelves vertically and place items symmetrically along each shelf's horizontal center
  const positions = [];
  let cursorY = -worldH / 2 + outerMarginY;

  for (let r = 0; r < shelves.length; r += 1) {
    const sh = shelves[r];
    const centerY = cursorY + sh.height / 2;
    let cursorX = -sh.width / 2;

    for (let c = 0; c < sh.items.length; c += 1) {
      const entry = sh.items[c];
      const centerX = cursorX + entry.widthPx / 2;
      positions.push({
        ...entry,
        row: r,
        col: c,
        x: centerX * scaleX,
        y: centerY * scaleY,
      });
      cursorX += entry.widthPx + gapX;
    }

    cursorY += sh.height + gapY;
  }

  return {
    mode: 'shelf',
    pxPerMm,
    cols: Math.max(...shelves.map((sh) => sh.items.length)),
    rows: shelves.length,
    cellW: Math.round(maxW + gapX),
    cellH: Math.round(maxH + gapY),
    maxW,
    maxH,
    worldW,
    worldH,
    periodX,
    periodY,
    canPanX,
    canPanY,
    positions,
  };
}
