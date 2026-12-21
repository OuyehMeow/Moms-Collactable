#!/usr/bin/env node
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveConfig } from '../src/server/config.mjs';
import { syncFromGDrive } from '../src/server/storage/gdriveProvider.mjs';
import { findPythonWithPillow } from './pythonHelper.mjs';

const args = process.argv.slice(2);
const replaceDemo = args.includes('--replace');
const skipThumbs = args.includes('--no-thumbs');
const positionalFolder = args.find((a) => !a.startsWith('-'));
const config = resolveConfig(args, process.env);
const folderInput = positionalFolder || config.gdriveFolderId;

if (!folderInput) {
  console.error(
    '用法: node scripts/sync_from_gdrive.mjs <GDRIVE_FOLDER_ID_OR_URL> [--data-dir <path>] [--replace] [--no-thumbs]'
  );
  process.exit(1);
}

// Guard against accidentally writing into the Git repository
const relToRepo = path.relative(config.repoRoot, config.dataRoot);
if (!relToRepo.startsWith('..') && !path.isAbsolute(relToRepo)) {
  console.error(
    `拒绝同步：DATA_ROOT (${config.dataRoot}) 位于 Git 仓库内。请指向仓库外部目录。`
  );
  process.exit(1);
}

try {
  const result = await syncFromGDrive({
    folderInput,
    dataRoot: config.dataRoot,
    replaceDemo,
    concurrency: 6,
    onProgress: (msg) => console.log(`[sync] ${msg}`),
  });

  console.log(
    `同步完成 [${result.mode}] run=${result.runId || '-'} -> ${config.dataRoot} (共 ${result.totalItems} 件，新下载 ${result.downloadedCount}，跳过未变 ${result.skippedCount}，清理旧文件 ${result.removedCount})`
  );

  if (!skipThumbs) {
    const py = findPythonWithPillow();
    if (py) {
      const thumbDir = path.join(config.dataRoot, 'cache', 'thumbs');
      const thumbScript = path.join(config.repoRoot, 'scripts', 'generate_thumbnails.py');
      console.log(`[thumbs] Generating WebP thumbnails via ${py.cmd} -> ${thumbDir}`);
      execFileSync(
        py.cmd,
        [...py.prefixArgs, thumbScript, '--media-dir', config.mediaDir, '--thumb-dir', thumbDir, '--max-edge', '520', '--quality', '86'],
        { stdio: 'inherit' }
      );
    } else {
      console.log(
        '[thumbs] 未检测到含 Pillow 的 Python（已尝试 python3 / python / py -3），已跳过缩略图生成。'
      );
    }
  }
} catch (err) {
  console.error('同步失败:', err.message);
  process.exit(1);
}
