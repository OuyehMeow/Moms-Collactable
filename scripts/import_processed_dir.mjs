#!/usr/bin/env node
/**
 * Local zero-CLI importer for a downloaded/synced Google Drive `processed/` folder.
 * Reads items_catalog.json, catalog_ledger.json, grouping_summary.json, catalog.csv,
 * incrementally copies images from `<processed>/items/` into external `DATA_ROOT/media/`,
 * writes `<DATA_ROOT>/collection.json`, and generates WebP thumbnails when Pillow is available.
 *
 * Usage:
 *   node scripts/import_processed_dir.mjs <LOCAL_PROCESSED_DIR> [--data-dir <path>] [--replace] [--no-thumbs]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveConfig } from '../src/server/config.mjs';
import {
  buildCollectionFromCatalog,
  parseCsvRows,
} from '../src/server/storage/gdriveProvider.mjs';
import { findPythonWithPillow } from './pythonHelper.mjs';

function main() {
  const args = process.argv.slice(2);
  const replaceDemo = args.includes('--replace');
  const skipThumbs = args.includes('--no-thumbs');

  // Extract positional dir argument (skipping --data-dir's value)
  let processedDirArg = null;
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--data-dir') {
      i += 1;
      continue;
    }
    if (a.startsWith('-')) continue;
    processedDirArg = a;
    break;
  }

  if (!processedDirArg) {
    console.error(
      '用法: node scripts/import_processed_dir.mjs <LOCAL_PROCESSED_DIR> [--data-dir <path>] [--replace] [--no-thumbs]'
    );
    process.exit(1);
  }

  const config = resolveConfig(args, process.env);

  // Strict Method-in-Cloud / Data-at-Local safety check
  const relToRepo = path.relative(config.repoRoot, config.dataRoot);
  if (!relToRepo.startsWith('..') && !path.isAbsolute(relToRepo)) {
    console.error(
      `拒绝写入：DATA_ROOT (${config.dataRoot}) 位于 Git 仓库内。请指向仓库外部目录。`
    );
    process.exit(1);
  }

  const processedDir = path.resolve(processedDirArg);
  const itemsDir = path.join(processedDir, 'items');
  const catalogPath = path.join(processedDir, 'items_catalog.json');

  if (!fs.existsSync(itemsDir) || !fs.statSync(itemsDir).isDirectory()) {
    console.error(`未找到 items/ 目录: ${itemsDir}`);
    process.exit(1);
  }
  if (!fs.existsSync(catalogPath)) {
    console.error(`未找到 items_catalog.json: ${catalogPath}`);
    process.exit(1);
  }

  fs.mkdirSync(config.mediaDir, { recursive: true });
  fs.mkdirSync(config.cacheDir, { recursive: true });

  const rawCatalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const ledgerPath = path.join(processedDir, 'catalog_ledger.json');
  const ledger = fs.existsSync(ledgerPath)
    ? JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))
    : null;
  const groupingPath = path.join(processedDir, 'grouping_summary.json');
  const groupingSummary = fs.existsSync(groupingPath)
    ? JSON.parse(fs.readFileSync(groupingPath, 'utf8'))
    : null;
  const csvPath = path.join(processedDir, 'catalog.csv');
  const csvMap = fs.existsSync(csvPath)
    ? parseCsvRows(fs.readFileSync(csvPath, 'utf8'))
    : new Map();

  const supported = /\.(png|jpg|jpeg|webp|svg)$/i;
  const srcFiles = fs
    .readdirSync(itemsDir, { withFileTypes: true })
    .filter((d) => d.isFile() && !d.name.startsWith('.') && supported.test(d.name))
    .map((d) => d.name)
    .sort();

  const syncedFilesSet = new Set();
  let copied = 0;
  let skipped = 0;

  for (const name of srcFiles) {
    const src = path.join(itemsDir, name);
    const dst = path.join(config.mediaDir, name);
    syncedFilesSet.add(name);

    const srcStat = fs.statSync(src);
    if (fs.existsSync(dst)) {
      const dstStat = fs.statSync(dst);
      if (dstStat.size === srcStat.size && Math.abs(dstStat.mtimeMs - srcStat.mtimeMs) < 1000) {
        skipped += 1;
        continue;
      }
    }
    fs.copyFileSync(src, dst);
    fs.utimesSync(dst, srcStat.atime, srcStat.mtime);
    copied += 1;
  }

  let removed = 0;
  if (replaceDemo) {
    for (const existing of fs.readdirSync(config.mediaDir)) {
      if (existing.startsWith('.')) continue;
      if (!syncedFilesSet.has(existing)) {
        const full = path.join(config.mediaDir, existing);
        if (fs.statSync(full).isFile()) {
          fs.unlinkSync(full);
          removed += 1;
        }
      }
    }
    const thumbsDir = path.join(config.cacheDir, 'thumbs');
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

  const collection = buildCollectionFromCatalog({
    rawCatalog,
    ledger,
    groupingSummary,
    csvMap,
    syncedFilesSet,
  });

  fs.writeFileSync(config.manifestPath, JSON.stringify(collection, null, 2) + '\n', 'utf8');
  console.log(
    `本地导入完成 [run=${collection.catalogVersion.runId}] -> ${config.dataRoot} (共 ${collection.items.length} 件，新复制 ${copied}，跳过未变 ${skipped}，清理旧文件 ${removed})`
  );

  if (!skipThumbs) {
    const py = findPythonWithPillow();
    if (py) {
      const thumbDir = path.join(config.cacheDir, 'thumbs');
      const thumbScript = path.join(config.repoRoot, 'scripts', 'generate_thumbnails.py');
      console.log(`[thumbs] Generating WebP thumbnails via ${[py.cmd, ...py.prefixArgs].join(' ')} -> ${thumbDir}`);
      execFileSync(
        py.cmd,
        [...py.prefixArgs, thumbScript, '--media-dir', config.mediaDir, '--thumb-dir', thumbDir, '--max-edge', '520', '--quality', '86'],
        { stdio: 'inherit' }
      );
    } else {
      console.log(
        '[thumbs] 未检测到含 Pillow 的 Python（已尝试 $PYTHON / python3 / python / py -3），已跳过缩略图生成（展厅仍可正常使用原图；安装 pip3 install pillow 后重跑可生成轻量 WebP）。'
      );
    }
  }
}

main();
