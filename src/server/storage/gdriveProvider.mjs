import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Extract a bare Google Drive folder ID from either a raw ID or full Drive URL.
 */
export function extractFolderId(input) {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return null;
}

async function runGdriveReadonly(args, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const { stdout } = await execFileAsync('gdrive', ['readonly', ...args], {
        maxBuffer: 32 * 1024 * 1024,
      });
      return stdout;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function listFolder(folderId) {
  const stdout = await runGdriveReadonly(['ls', folderId, '--max', '0', '--json']);
  const parsed = JSON.parse(stdout);
  return Array.isArray(parsed) ? parsed : (parsed.files || []);
}

async function downloadFile(fileId, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpPath = `${outPath}.part`;
  try {
    await runGdriveReadonly(['download', fileId, '--out', tmpPath], 3);
    fs.renameSync(tmpPath, outPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    throw err;
  }
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    () => next()
  );
  await Promise.all(workers);
  return results;
}

function mapCategory(objectType = '') {
  const t = String(objectType).trim();
  if (t.includes('公益贴花') || t.includes('非邮政')) {
    return { category: 'cinderella', isNonPostal: true };
  }
  if (
    t === '单枚新票' ||
    t === '连票与方连' ||
    t === '整版与半版票' ||
    t === '信销剪片'
  ) {
    return { category: 'stamp', isNonPostal: false };
  }
  if (t.includes('钱币') || t.includes('硬币') || t.includes('银币') || t.includes('古钱')) {
    return { category: 'coin', isNonPostal: false };
  }
  return { category: 'cover', isNonPostal: false };
}

function parseDimensions(rawItem, csvRow) {
  const wNum = Number(rawItem.width_mm ?? csvRow?.width_mm);
  const hNum = Number(rawItem.height_mm ?? csvRow?.height_mm);
  let width = Number.isFinite(wNum) && wNum > 0 ? wNum : 0;
  let height = Number.isFinite(hNum) && hNum > 0 ? hNum : 0;

  if ((!width || !height) && typeof rawItem.dimensions_mm === 'string') {
    const m = rawItem.dimensions_mm.match(/([\d.]+)\s*[×xX*]\s*([\d.]+)/);
    if (m) {
      width = width || Number(m[1]);
      height = height || Number(m[2]);
    }
  }

  const objType = String(rawItem.object_type || '');
  const thickness = objType.includes('邮折')
    ? 1.6
    : objType.includes('封')
      ? 0.42
      : objType.includes('卡')
        ? 0.55
        : 0.14;

  return {
    width: width || 100,
    height: height || 70,
    thickness,
  };
}

export function parseCsvRows(csvText) {
  const lines = csvText.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return new Map();

  function splitCsvLine(line) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  const headers = splitCsvLine(lines[0]);
  const map = new Map();
  for (let i = 1; i < lines.length; i += 1) {
    const vals = splitCsvLine(lines[i]);
    const row = {};
    for (let j = 0; j < headers.length; j += 1) {
      row[headers[j]] = vals[j] ?? '';
    }
    if (row.item_id) map.set(row.item_id, row);
    if (row.filename) map.set(row.filename, row);
  }
  return map;
}

function uniqueNonEmpty(arr) {
  const seen = new Set();
  const out = [];
  for (const v of arr) {
    const s = String(v || '').trim();
    if (s && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

function inferMultiViewLabel(itemId, titleZh) {
  if (itemId.endsWith('32_01') || String(titleZh).includes('封面')) return '封面';
  if (itemId.endsWith('33_01') || String(titleZh).includes('半展开')) return '半展开';
  if (itemId.endsWith('34_01') || String(titleZh).includes('全展开')) return '全展开';
  return itemId.split('_').pop() || '视图';
}

export function buildCollectionFromCatalog({ rawCatalog, ledger, groupingSummary, csvMap, syncedFilesSet }) {
  const rawItems = Array.isArray(rawCatalog) ? rawCatalog : (rawCatalog.items || []);

  // Build multi-view lookup from ledger.physical_multi_view_groups
  const mvByItemId = new Map();
  const titleById = new Map(rawItems.map((it) => [it.item_id, it.title_zh || it.item_id]));
  const mvGroups = Array.isArray(ledger?.physical_multi_view_groups)
    ? ledger.physical_multi_view_groups
    : [];
  for (const grp of mvGroups) {
    const allIds = Array.isArray(grp.all_item_ids) ? grp.all_item_ids : [];
    const members = allIds.map((id) => ({
      id,
      label: inferMultiViewLabel(id, titleById.get(id)),
      title: titleById.get(id) || id,
      isPrimary: id === grp.primary_item_id,
    }));
    for (const id of allIds) {
      mvByItemId.set(id, {
        groupId: grp.group_id,
        description: grp.description || '',
        primaryItemId: grp.primary_item_id,
        members,
      });
    }
  }

  // Build cross-item same-stamp index
  const itemsByStampKey = new Map();
  for (const raw of rawItems) {
    const stamps = Array.isArray(raw.stamps_contained) ? raw.stamps_contained : [];
    for (const st of stamps) {
      const key = String(st?.stamp_key || '').trim();
      if (!key) continue;
      if (!itemsByStampKey.has(key)) itemsByStampKey.set(key, []);
      itemsByStampKey.get(key).push(raw.item_id);
    }
  }

  // Sort deterministically by catalog order (decade/date/item_id) — shelf packer arranges visually by height
  const items = rawItems.map((raw, idx) => {
    const filename = String(raw.filename || '').trim();
    const stem = path.basename(filename, path.extname(filename));
    const itemId = String(raw.item_id || stem);
    const csvRow = csvMap?.get(itemId) || csvMap?.get(filename);
    const { category, isNonPostal } = mapCategory(raw.object_type);
    const stamps = Array.isArray(raw.stamps_contained) ? raw.stamps_contained : [];
    const denoms = uniqueNonEmpty(stamps.map((s) => s.denomination));
    const refs = uniqueNonEmpty(stamps.map((s) => s.catalog_ref));
    const mvInfo = mvByItemId.get(itemId) || null;

    let denomination = '—';
    if (isNonPostal) {
      denomination = '非邮政（无面值）';
    } else if (denoms.length > 0) {
      denomination = denoms.length <= 4 ? denoms.join('、') : `${denoms.slice(0, 3).join('、')} 等 ${denoms.length} 种`;
    } else if (mvInfo && itemId !== mvInfo.primaryItemId) {
      denomination = '见全展开视图';
    }

    // Related items sharing the same stamp_key (cap at 8 to keep JSON lean)
    const relatedMap = new Map();
    for (const st of stamps) {
      const key = String(st?.stamp_key || '').trim();
      if (!key) continue;
      const peers = itemsByStampKey.get(key) || [];
      for (const peerId of peers) {
        if (peerId === itemId) continue;
        if (!relatedMap.has(peerId)) {
          relatedMap.set(peerId, {
            id: peerId,
            title: titleById.get(peerId) || peerId,
            sharedStampKeys: [],
          });
        }
        const entry = relatedMap.get(peerId);
        if (!entry.sharedStampKeys.includes(key)) {
          entry.sharedStampKeys.push(key);
        }
      }
    }
    const relatedStampItems = Array.from(relatedMap.values()).slice(0, 8);

    const dimensionsMm = parseDimensions(raw, csvRow);
    const catalogNo = itemId;
    const countryRegion = String(raw.country_region || '').trim();
    const objectType = String(raw.object_type || '').trim();
    const materialParts = [objectType, countryRegion].filter(Boolean);
    const thumbFile = `${stem}.webp`;

    // Warn gently if an item listed in catalog wasn't found in items/
    const imageFile = syncedFilesSet && !syncedFilesSet.has(filename) ? '' : filename;

    return {
      id: itemId,
      catalogNo,
      category,
      subcategory: objectType || (category === 'stamp' ? '邮票' : '封片'),
      isNonPostal,
      title: raw.title_zh || raw.title_en || itemId,
      subtitle: raw.title_en || '',
      year: raw.date_exact || raw.decade_tag || '年代待考',
      decade: raw.decade_tag || '',
      countryRegion,
      origin: raw.origin_place || countryRegion || '发行地待补充',
      denomination,
      catalogRef: refs.length <= 5 ? refs.join('、') : `${refs.slice(0, 4).join('、')} 等 ${refs.length} 项`,
      material: materialParts.join(' · ') || '纸质藏品',
      dimensionsMm,
      shape: 'rect',
      tone: 'paper',
      condition: raw.condition_status || '实拍扫描',
      description: raw.background_zh || raw.visual_description || '',
      visualDescription: raw.visual_description || '',
      postmarkInfo: raw.postmark_info || '',
      addressee: raw.addressee || '',
      cachetDetails: raw.cachet_or_margin_details || '',
      confidenceNotes: raw.confidence_notes || '',
      stampsContained: stamps,
      tags: Array.isArray(raw.tags) ? raw.tags : [],
      cohortCode: raw.cohort_code || '',
      provenance: raw.collector_cohort || '家族旧藏',
      image: imageFile,
      thumb: imageFile ? thumbFile : null,
      backImage: null,
      multiViewGroup: mvInfo,
      relatedStampItems,
      _sortOrder: idx,
    };
  }).filter((it) => Boolean(it.image)).map(({ _sortOrder, ...rest }) => rest);

  // Attach catalogNo onto relatedStampItems
  const validIds = new Set(items.map((it) => it.id));
  for (const item of items) {
    item.relatedStampItems = item.relatedStampItems
      .filter((r) => validIds.has(r.id))
      .map((r) => ({ ...r, catalogNo: r.id }));
  }

  const catalogVersion = {
    runId: ledger?.last_run_id || 'unknown',
    updatedAtUtc: ledger?.updated_at_utc || new Date().toISOString(),
    totalItems: items.length,
    uniquePhysicalItems:
      ledger?.unique_physical_items_estimate ??
      (items.length - Math.max(0, mvGroups.reduce((sum, g) => sum + ((g.all_item_ids?.length || 1) - 1), 0))),
    totalStampUnits: ledger?.total_stamp_units_counted ?? groupingSummary?.totals?.total_stamp_units ?? null,
    uniqueStampKeys: ledger?.unique_stamp_keys_count ?? groupingSummary?.totals?.unique_stamp_keys ?? null,
  };

  return {
    title: '母亲的珍藏',
    subtitle: '实拍邮品与典藏文献陈列案',
    description: `收录 ${catalogVersion.totalItems} 件实拍扫描藏品（约 ${catalogVersion.uniquePhysicalItems} 件独立实物，${catalogVersion.totalStampUnits ?? '—'} 枚邮票/贴花单元），均按真实毫米尺寸比例陈列。`,
    catalogVersion,
    items,
  };
}

/**
 * Strictly READ-ONLY sync from Google Drive folder into external DATA_ROOT.
 * Supports the structured `processed/` layout (items/, items_catalog.json,
 * catalog_ledger.json, grouping_summary.json, catalog.csv) with incremental
 * fingerprint diffing and bounded download concurrency.
 * Never mutates anything on Google Drive and never writes inside the Git repo.
 */
export async function syncFromGDrive({
  folderInput,
  dataRoot,
  replaceDemo = false,
  concurrency = 6,
  onProgress = () => {},
}) {
  const folderId = extractFolderId(folderInput);
  if (!folderId) {
    throw new Error(`无法解析有效的 Google Drive 文件夹 ID 或链接: ${folderInput}`);
  }

  const mediaDir = path.join(dataRoot, 'media');
  const cacheDir = path.join(dataRoot, 'cache', 'gdrive-catalog');
  const syncStatePath = path.join(dataRoot, 'cache', 'sync_state.json');
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  // Read prior local sync fingerprints for incremental skipping
  let prevState = { files: {} };
  if (fs.existsSync(syncStatePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(syncStatePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.files) {
        prevState = parsed;
      }
    } catch {
      prevState = { files: {} };
    }
  }

  onProgress(`Listing Drive folder ${folderId}...`);
  const topEntries = await listFolder(folderId);
  const byName = new Map(topEntries.map((e) => [e.name, e]));

  const itemsFolderEntry = byName.get('items');
  const isStructuredProcessed =
    itemsFolderEntry &&
    itemsFolderEntry.mimeType === 'application/vnd.google-apps.folder' &&
    byName.has('items_catalog.json');

  if (!isStructuredProcessed) {
    // Simple flat-folder fallback (read-only)
    const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
    const mediaEntries = topEntries.filter((e) => imageExts.has(path.extname(e.name || '').toLowerCase()));
    let downloadedCount = 0;
    let skippedCount = 0;
    const nextFiles = {};

    await runPool(mediaEntries, concurrency, async (file) => {
      const safeName = path.basename(file.name);
      const outPath = path.join(mediaDir, safeName);
      const fp = {
        drive_file_id: file.id,
        size_bytes: String(file.size ?? ''),
        modified_time: file.modifiedTime || '',
      };
      nextFiles[safeName] = fp;

      const prev = prevState.files?.[safeName];
      const unchanged =
        prev &&
        prev.drive_file_id === fp.drive_file_id &&
        prev.size_bytes === fp.size_bytes &&
        prev.modified_time === fp.modified_time &&
        fs.existsSync(outPath);

      if (unchanged) {
        skippedCount += 1;
        return;
      }
      await downloadFile(file.id, outPath);
      downloadedCount += 1;
    });

    if (replaceDemo) {
      for (const existing of fs.readdirSync(mediaDir)) {
        if (!nextFiles[existing]) {
          fs.unlinkSync(path.join(mediaDir, existing));
        }
      }
    }

    fs.writeFileSync(
      syncStatePath,
      JSON.stringify({ folderId, updatedAt: new Date().toISOString(), files: nextFiles }, null, 2) + '\n',
      'utf8'
    );

    return {
      mode: 'flat',
      folderId,
      totalItems: mediaEntries.length,
      downloadedCount,
      skippedCount,
      removedCount: 0,
      runId: null,
    };
  }

  // Structured processed/ sync
  const metadataNames = [
    'items_catalog.json',
    'catalog_ledger.json',
    'grouping_summary.json',
    'catalog.csv',
  ];

  for (const metaName of metadataNames) {
    const entry = byName.get(metaName);
    if (!entry) continue;
    onProgress(`Downloading metadata: ${metaName}`);
    await downloadFile(entry.id, path.join(cacheDir, metaName));
  }

  const rawCatalog = JSON.parse(fs.readFileSync(path.join(cacheDir, 'items_catalog.json'), 'utf8'));
  const ledgerPath = path.join(cacheDir, 'catalog_ledger.json');
  const ledger = fs.existsSync(ledgerPath)
    ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))
    : null;
  const groupingPath = path.join(cacheDir, 'grouping_summary.json');
  const groupingSummary = fs.existsSync(groupingPath)
    ? JSON.parse(fs.readFileSync(groupingPath, 'utf8'))
    : null;
  const csvPath = path.join(cacheDir, 'catalog.csv');
  const csvMap = fs.existsSync(csvPath)
    ? parseCsvRows(fs.readFileSync(csvPath, 'utf8'))
    : new Map();

  onProgress(`Listing items/ subfolder (${itemsFolderEntry.id})...`);
  const itemFiles = (await listFolder(itemsFolderEntry.id)).filter((e) =>
    /\.(png|jpg|jpeg|webp|svg)$/i.test(e.name || '')
  );

  let downloadedCount = 0;
  let skippedCount = 0;
  let completed = 0;
  const nextFiles = {};
  const syncedFilesSet = new Set();

  onProgress(`Syncing ${itemFiles.length} media files (concurrency=${concurrency})...`);
  await runPool(itemFiles, concurrency, async (file) => {
    const safeName = path.basename(file.name);
    const outPath = path.join(mediaDir, safeName);
    const fp = {
      drive_file_id: file.id,
      size_bytes: String(file.size ?? ''),
      modified_time: file.modifiedTime || '',
    };
    nextFiles[safeName] = fp;
    syncedFilesSet.add(safeName);

    const prev = prevState.files?.[safeName];
    const unchanged =
      prev &&
      prev.drive_file_id === fp.drive_file_id &&
      prev.size_bytes === fp.size_bytes &&
      prev.modified_time === fp.modified_time &&
      fs.existsSync(outPath);

    if (unchanged) {
      skippedCount += 1;
    } else {
      await downloadFile(file.id, outPath);
      downloadedCount += 1;
    }
    completed += 1;
    if (completed % 25 === 0 || completed === itemFiles.length) {
      onProgress(`Progress: ${completed}/${itemFiles.length} (downloaded=${downloadedCount}, skipped=${skippedCount})`);
    }
  });

  // Remove stale / demo media files when replaceDemo is enabled
  let removedCount = 0;
  if (replaceDemo) {
    for (const existing of fs.readdirSync(mediaDir)) {
      if (existing.startsWith('.')) continue;
      if (!syncedFilesSet.has(existing)) {
        const full = path.join(mediaDir, existing);
        if (fs.statSync(full).isFile()) {
          fs.unlinkSync(full);
          removedCount += 1;
        }
      }
    }
    const thumbsDir = path.join(dataRoot, 'cache', 'thumbs');
    if (fs.existsSync(thumbsDir)) {
      const validStems = new Set(
        Array.from(syncedFilesSet).map((f) => path.basename(f, path.extname(f)))
      );
      for (const tFile of fs.readdirSync(thumbsDir)) {
        const stem = path.basename(tFile, path.extname(tFile));
        if (!validStems.has(stem)) {
          fs.unlinkSync(path.join(thumbsDir, tFile));
        }
      }
    }
  }

  // Write enriched collection.json
  const collection = buildCollectionFromCatalog({
    rawCatalog,
    ledger,
    groupingSummary,
    csvMap,
    syncedFilesSet,
  });

  const targetManifest = path.join(dataRoot, 'collection.json');
  fs.writeFileSync(targetManifest, JSON.stringify(collection, null, 2) + '\n', 'utf8');

  // Persist incremental sync state
  fs.writeFileSync(
    syncStatePath,
    JSON.stringify(
      {
        folderId,
        lastRunId: collection.catalogVersion.runId,
        updatedAtUtc: collection.catalogVersion.updatedAtUtc,
        syncedAt: new Date().toISOString(),
        files: nextFiles,
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  return {
    mode: 'structured-processed',
    folderId,
    runId: collection.catalogVersion.runId,
    totalItems: collection.items.length,
    downloadedCount,
    skippedCount,
    removedCount,
  };
}
