#!/usr/bin/env node
/**
 * Builds a static Firebase Hosting deployment bundle from the external DATA_ROOT
 * without committing any media or runtime manifests into the Git repository.
 *
 * Usage:
 *   node scripts/build_firebase_bundle.mjs [--out-dir <path>] [--data-dir <path>] [--max-edge 1800] [--quality 90]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveConfig } from '../src/server/config.mjs';
import { LocalStorageProvider } from '../src/server/storage/localProvider.mjs';
import { findPythonWithPillow } from './pythonHelper.mjs';

function parseArgValue(argv, flag) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === flag && argv[i + 1]) return argv[i + 1];
    if (argv[i].startsWith(`${flag}=`)) return argv[i].slice(flag.length + 1);
  }
  return null;
}

function encodeSegmentPath(prefix, relName) {
  const clean = String(relName).replace(/^\/+/, '').replaceAll('\\', '/');
  return `${prefix}${clean.split('/').map(encodeURIComponent).join('/')}`;
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function dirSizeBytes(dir) {
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += dirSizeBytes(full);
    } else if (entry.isFile()) {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

function formatMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function main() {
  const argv = process.argv.slice(2);
  const config = resolveConfig(argv, process.env);

  const outArg = parseArgValue(argv, '--out-dir');
  const maxEdge = parseArgValue(argv, '--max-edge') || '1800';
  const quality = parseArgValue(argv, '--quality') || '90';
  const outDir = outArg
    ? path.resolve(outArg)
    : path.join(config.dataRoot, 'dist-firebase');

  if (!fs.existsSync(config.mediaDir)) {
    console.error(`未找到媒体目录: ${config.mediaDir}`);
    process.exit(1);
  }

  const thumbsDir = path.join(config.cacheDir, 'thumbs');
  const webFullDir = path.join(config.cacheDir, 'web_full');

  // 1. Ensure tabletop thumbnails & high-res WebP detail assets when Pillow is installed
  const py = findPythonWithPillow();
  if (py) {
    console.log(`[bundle] Using Python interpreter: ${[py.cmd, ...py.prefixArgs].join(' ')}`);
    console.log(`[bundle] Ensuring thumbnails in ${thumbsDir}`);
    execFileSync(
      py.cmd,
      [
        ...py.prefixArgs,
        path.join(config.repoRoot, 'scripts', 'generate_thumbnails.py'),
        '--media-dir', config.mediaDir,
        '--thumb-dir', thumbsDir,
        '--max-edge', '520',
        '--quality', '86',
      ],
      { stdio: 'inherit' }
    );

    console.log(`[bundle] Exporting full-res WebP (max-edge=${maxEdge}, quality=${quality}) in ${webFullDir}`);
    execFileSync(
      py.cmd,
      [
        ...py.prefixArgs,
        path.join(config.repoRoot, 'scripts', 'export_webp_full.py'),
        '--media-dir', config.mediaDir,
        '--out-dir', webFullDir,
        '--max-edge', String(maxEdge),
        '--quality', String(quality),
      ],
      { stdio: 'inherit' }
    );
  } else {
    console.warn(
      '[bundle] 未检测到含 Pillow 的 Python（已尝试 $PYTHON / python3 / python / py -3），将直接打包原始图片（推荐执行 `pip3 install pillow` 或设置 `PYTHON=<python路径>` 以压缩为 ~24 MB 高清 WebP）。'
    );
  }

  // 2. Recreate clean output bundle directory
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'api', 'thumb'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'api', 'media'), { recursive: true });

  // Copy static frontend assets
  copyDirRecursive(config.publicDir, outDir);

  // 3. Load normalized manifest via LocalStorageProvider and copy referenced media
  const storage = new LocalStorageProvider(config);
  const collection = await storage.getCollection();

  let thumbCount = 0;
  let fullWebpCount = 0;
  let rawFallbackCount = 0;
  const staticItems = collection.items.map((item) => {
    const outItem = { ...item };

    if (item.image) {
      const stem = path.basename(item.image, path.extname(item.image));
      const webpName = `${stem}.webp`;
      const webpFullSrc = path.join(webFullDir, webpName);
      const origSrc = path.join(config.mediaDir, item.image);

      if (fs.existsSync(webpFullSrc)) {
        fs.copyFileSync(webpFullSrc, path.join(outDir, 'api', 'media', webpName));
        outItem.imageUrl = encodeSegmentPath('/api/media/', webpName);
        fullWebpCount += 1;
      } else if (fs.existsSync(origSrc)) {
        const dest = path.join(outDir, 'api', 'media', item.image);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(origSrc, dest);
        outItem.imageUrl = encodeSegmentPath('/api/media/', item.image);
        rawFallbackCount += 1;
      }

      const thumbSrc = path.join(thumbsDir, webpName);
      if (fs.existsSync(thumbSrc)) {
        fs.copyFileSync(thumbSrc, path.join(outDir, 'api', 'thumb', webpName));
        outItem.thumbUrl = encodeSegmentPath('/api/thumb/', webpName);
        thumbCount += 1;
      } else {
        outItem.thumbUrl = outItem.imageUrl;
      }
    }

    return outItem;
  });

  const staticCollection = {
    ...collection,
    items: staticItems,
  };

  fs.writeFileSync(
    path.join(outDir, 'api', 'collection.json'),
    JSON.stringify(staticCollection, null, 2) + '\n',
    'utf8'
  );

  const thumbBytes = dirSizeBytes(path.join(outDir, 'api', 'thumb'));
  const mediaBytes = dirSizeBytes(path.join(outDir, 'api', 'media'));
  const totalBytes = dirSizeBytes(outDir);
  const fullLabel =
    rawFallbackCount === 0
      ? 'Full WebP'
      : fullWebpCount === 0
        ? 'Full Media (raw fallback)'
        : `Full Media (${fullWebpCount} WebP, ${rawFallbackCount} raw)`;

  console.log('\n[bundle] Firebase static bundle ready:');
  console.log(`  Output:    ${outDir}`);
  console.log(`  Items:     ${staticItems.length} (run=${staticCollection.catalogVersion?.runId || '-'})`);
  console.log(`  Thumbs:    ${thumbCount} files (${formatMb(thumbBytes)})`);
  console.log(`  ${fullLabel}: ${fullWebpCount + rawFallbackCount} files (${formatMb(mediaBytes)})`);
  console.log(`  Total:     ${formatMb(totalBytes)}`);
}

main().catch((err) => {
  console.error('[bundle] Failed:', err.message);
  process.exit(1);
});
