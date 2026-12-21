import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SUPPORTED_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif']);
const SUPPORTED_CATEGORIES = new Set(['coin', 'stamp', 'cover', 'cinderella']);

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.gif': 'image/gif',
};

function encodeApiUrl(prefix, relPath) {
  const clean = String(relPath).replace(/^\/+/, '').replaceAll('\\', '/');
  return `${prefix}${clean.split('/').map(encodeURIComponent).join('/')}`;
}

function normalizeDimensions(raw, category) {
  const dim = raw && typeof raw === 'object' ? raw : {};
  if (typeof dim.diameter === 'number' && Number.isFinite(dim.diameter) && dim.diameter > 0) {
    return {
      width: dim.diameter,
      height: dim.diameter,
      thickness:
        typeof dim.thickness === 'number' && Number.isFinite(dim.thickness) && dim.thickness > 0
          ? dim.thickness
          : category === 'coin'
            ? 2.0
            : 0.14,
      diameter: dim.diameter,
    };
  }
  const defaultWidth = category === 'coin' ? 28 : category === 'cover' ? 165 : 30;
  const defaultHeight = category === 'coin' ? 28 : category === 'cover' ? 95 : 38;
  const width =
    typeof dim.width === 'number' && Number.isFinite(dim.width) && dim.width > 0
      ? dim.width
      : defaultWidth;
  const height =
    typeof dim.height === 'number' && Number.isFinite(dim.height) && dim.height > 0
      ? dim.height
      : defaultHeight;
  const thickness =
    typeof dim.thickness === 'number' && Number.isFinite(dim.thickness) && dim.thickness > 0
      ? dim.thickness
      : category === 'coin'
        ? 2.0
        : category === 'cover'
          ? 0.42
          : 0.14;
  return { width, height, thickness };
}

function normalizeItem(raw, index, thumbsDir, fallbackPrefix = 'MC') {
  const rawCategory = String(raw.category || '').trim();
  const category = SUPPORTED_CATEGORIES.has(rawCategory)
    ? rawCategory
    : rawCategory === 'stamp'
      ? 'stamp'
      : 'coin';
  const shape = raw.shape || (category === 'coin' ? 'circle' : 'rect');
  const tone = raw.tone || (category === 'coin' ? 'silver' : 'paper');
  const dimensionsMm = normalizeDimensions(raw.dimensionsMm, category);
  const catalogNo =
    typeof raw.catalogNo === 'string' && raw.catalogNo.trim()
      ? raw.catalogNo.trim()
      : `${fallbackPrefix}-${String(index + 1).padStart(3, '0')}`;
  const imageRef = typeof raw.image === 'string' ? raw.image.trim() : '';
  const backRef = typeof raw.backImage === 'string' ? raw.backImage.trim() : '';
  const thumbRef = typeof raw.thumb === 'string' ? raw.thumb.trim() : '';

  const imageUrl = imageRef
    ? (imageRef.startsWith('/api/') ? imageRef : encodeApiUrl('/api/media/', imageRef))
    : null;

  let thumbUrl = imageUrl;
  if (thumbRef) {
    if (thumbRef.startsWith('/api/')) {
      thumbUrl = thumbRef;
    } else if (thumbsDir && fs.existsSync(path.join(thumbsDir, thumbRef))) {
      thumbUrl = encodeApiUrl('/api/thumb/', thumbRef);
    }
  } else if (imageRef && thumbsDir) {
    const stem = path.basename(imageRef, path.extname(imageRef));
    const webpCandidate = `${stem}.webp`;
    if (fs.existsSync(path.join(thumbsDir, webpCandidate))) {
      thumbUrl = encodeApiUrl('/api/thumb/', webpCandidate);
    }
  }

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `item-${String(index + 1).padStart(3, '0')}`,
    catalogNo,
    category,
    subcategory:
      raw.subcategory ||
      (category === 'coin'
        ? '钱币'
        : category === 'cover'
          ? '封片'
          : category === 'cinderella'
            ? '公益贴花'
            : '邮票'),
    isNonPostal: Boolean(raw.isNonPostal || category === 'cinderella'),
    title: raw.title || '未命名藏品',
    subtitle: raw.subtitle || '',
    year: raw.year != null ? String(raw.year) : '年代待考',
    decade: raw.decade || '',
    countryRegion: raw.countryRegion || '',
    origin: raw.origin || '发行地待补充',
    denomination: raw.denomination || '—',
    catalogRef: raw.catalogRef || '',
    material: raw.material || (category === 'coin' ? '金属' : '邮票纸'),
    dimensionsMm,
    shape,
    tone,
    condition: raw.condition || '藏品实拍',
    description:
      raw.description ||
      '可通过编辑外部 DATA_ROOT 中的 collection.json 补全此件藏品的馆藏说明与历史故事。',
    visualDescription: raw.visualDescription || '',
    postmarkInfo: raw.postmarkInfo || '',
    addressee: raw.addressee || '',
    cachetDetails: raw.cachetDetails || '',
    confidenceNotes: raw.confidenceNotes || '',
    stampsContained: Array.isArray(raw.stampsContained) ? raw.stampsContained : [],
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    cohortCode: raw.cohortCode || '',
    provenance: raw.provenance || '家族私藏',
    multiViewGroup: raw.multiViewGroup || null,
    relatedStampItems: Array.isArray(raw.relatedStampItems) ? raw.relatedStampItems : [],
    image: imageRef,
    imageUrl,
    thumb: thumbRef || null,
    thumbUrl,
    backImage: backRef || null,
    backImageUrl: backRef
      ? (backRef.startsWith('/api/') ? backRef : encodeApiUrl('/api/media/', backRef))
      : null,
  };
}

function humanizeFilename(filename) {
  const stem = path.basename(filename, path.extname(filename));
  return stem.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || stem;
}

function inferCategoryFromName(filename) {
  const lower = filename.toLowerCase();
  if (/(stamp|sheet|post|mail|penny|monkey|peony|guilin|dunhuang|porcelain|邮票|票)/.test(lower)) {
    return 'stamp';
  }
  return 'coin';
}

function checkGdriveCliAvailable() {
  try {
    execFileSync('which', ['gdrive'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export class LocalStorageProvider {
  constructor(config) {
    this.config = config;
    this.thumbsDir = path.join(config.cacheDir, 'thumbs');
    this._gdriveCliAvailable = null;
  }

  _listMediaFilesRecursively(dir = this.config.mediaDir, prefix = '') {
    if (!fs.existsSync(dir)) return [];
    const results = [];
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        results.push(...this._listMediaFilesRecursively(full, rel));
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (SUPPORTED_MEDIA_EXTS.has(ext)) {
          results.push(rel.replaceAll('\\', '/'));
        }
      }
    }
    return results.sort();
  }

  async getCollection() {
    const { manifestPath } = this.config;
    let manifest = {
      title: '母亲的珍藏',
      subtitle: '邮票与钱币陈列案',
      description: '私人典藏邮票与钱币数字展厅。',
      catalogVersion: null,
      items: [],
    };

    if (fs.existsSync(manifestPath)) {
      const raw = fs.readFileSync(manifestPath, 'utf8');
      const parsed = JSON.parse(raw);
      manifest = {
        title: parsed.title || manifest.title,
        subtitle: parsed.subtitle || manifest.subtitle,
        description: parsed.description || manifest.description,
        catalogVersion: parsed.catalogVersion || null,
        items: Array.isArray(parsed.items) ? parsed.items : [],
      };
    }

    const items = manifest.items.map((item, idx) =>
      normalizeItem(item, idx, this.thumbsDir)
    );
    const referencedFiles = new Set();
    for (const item of items) {
      if (item.image) referencedFiles.add(item.image.replace(/^\/+/, '').replaceAll('\\', '/'));
      if (item.backImage) referencedFiles.add(item.backImage.replace(/^\/+/, '').replaceAll('\\', '/'));
    }

    // Auto-discover any extra images dropped directly into DATA_ROOT/media/
    const discovered = this._listMediaFilesRecursively();
    let autoIndex = items.length;
    for (const relPath of discovered) {
      if (referencedFiles.has(relPath)) continue;
      const category = inferCategoryFromName(relPath);
      items.push(
        normalizeItem(
          {
            id: `auto-${autoIndex + 1}`,
            catalogNo: `AD-${String(autoIndex + 1).padStart(3, '0')}`,
            category,
            subcategory: category === 'coin' ? '自动收录钱币' : '自动收录邮票',
            title: humanizeFilename(relPath),
            subtitle: '自媒体目录自动发现',
            year: '待补充',
            origin: '待补充',
            denomination: '—',
            material: category === 'coin' ? '金属（待标注）' : '纸质（待标注）',
            dimensionsMm:
              category === 'coin'
                ? { diameter: 30, thickness: 2.0 }
                : { width: 32, height: 40, thickness: 0.14 },
            shape: category === 'coin' ? 'circle' : 'rect',
            tone: category === 'coin' ? 'silver' : 'paper',
            condition: '实物待鉴定',
            description: `已自动从媒体目录载入文件 ${relPath}。在 collection.json 中添加同名条目即可展示完整博物馆考据信息。`,
            provenance: '外部媒体目录自动发现',
            image: relPath,
          },
          autoIndex,
          this.thumbsDir
        )
      );
      autoIndex += 1;
    }

    return {
      title: manifest.title,
      subtitle: manifest.subtitle,
      description: manifest.description,
      catalogVersion: manifest.catalogVersion,
      itemCount: items.length,
      items,
      dataRootConfigured: fs.existsSync(this.config.dataRoot),
    };
  }

  _resolveSafeFile(baseDir, rawRelPath) {
    if (typeof rawRelPath !== 'string' || !rawRelPath.trim()) {
      return { ok: false, status: 400, error: 'Missing media path' };
    }
    if (rawRelPath.includes('\0')) {
      return { ok: false, status: 400, error: 'Invalid media path' };
    }

    const normalizedInput = rawRelPath.replaceAll('\\', '/').replace(/^\/+/, '');
    const parts = normalizedInput.split('/');
    if (parts.some((seg) => seg === '..' || seg === '')) {
      return { ok: false, status: 403, error: 'Path traversal forbidden' };
    }

    const rootResolved = path.resolve(baseDir);
    if (!fs.existsSync(rootResolved)) {
      return { ok: false, status: 404, error: 'Directory not found' };
    }

    const candidate = path.resolve(rootResolved, normalizedInput);
    const relative = path.relative(rootResolved, candidate);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return { ok: false, status: 403, error: 'Access outside directory forbidden' };
    }

    if (!fs.existsSync(candidate)) {
      return { ok: false, status: 404, error: 'File not found' };
    }

    let realRoot;
    let realCandidate;
    try {
      realRoot = fs.realpathSync(rootResolved);
      realCandidate = fs.realpathSync(candidate);
    } catch {
      return { ok: false, status: 404, error: 'File unavailable' };
    }

    const realRel = path.relative(realRoot, realCandidate);
    if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
      return { ok: false, status: 403, error: 'Symlink escape forbidden' };
    }

    const stat = fs.statSync(realCandidate);
    if (!stat.isFile()) {
      return { ok: false, status: 404, error: 'Not a file' };
    }

    const ext = path.extname(realCandidate).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || 'application/octet-stream';
    if (!SUPPORTED_MEDIA_EXTS.has(ext)) {
      return { ok: false, status: 403, error: 'Unsupported media file type' };
    }

    return {
      ok: true,
      filePath: realCandidate,
      contentType,
      stat,
    };
  }

  async resolveMediaFile(rawRelPath) {
    return this._resolveSafeFile(this.config.mediaDir, rawRelPath);
  }

  async resolveThumbFile(rawRelPath) {
    return this._resolveSafeFile(this.thumbsDir, rawRelPath);
  }

  async getHealth() {
    if (this._gdriveCliAvailable === null) {
      this._gdriveCliAvailable = checkGdriveCliAvailable();
    }
    let itemCount = 0;
    let catalogRunId = null;
    try {
      const col = await this.getCollection();
      itemCount = col.itemCount;
      catalogRunId = col.catalogVersion?.runId || null;
    } catch {
      itemCount = 0;
    }
    return {
      status: 'ok',
      data_root: this.config.dataRoot,
      data_root_source: this.config.dataRootSource,
      data_root_exists: fs.existsSync(this.config.dataRoot),
      item_count: itemCount,
      catalog_run_id: catalogRunId,
      storage_provider: 'local',
      gdrive_cli_available: this._gdriveCliAvailable,
      gdrive_configured: Boolean(this.config.gdriveFolderId),
    };
  }
}
