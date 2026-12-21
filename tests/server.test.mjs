import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveConfig } from '../src/server/config.mjs';
import { createAppServer } from '../src/server/index.mjs';
import { buildCollectionFromCatalog } from '../src/server/storage/gdriveProvider.mjs';
import { findPythonWithPillow } from '../scripts/pythonHelper.mjs';

test('resolveConfig respects precedence: CLI > env > user-config > fallback', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-cfg-'));
  const cfgFile = path.join(tmpDir, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ dataDir: '/tmp/from-file' }), 'utf8');

  try {
    const fromFile = resolveConfig([], {}, { userConfigPath: cfgFile });
    assert.equal(fromFile.dataRoot, '/tmp/from-file');
    assert.equal(fromFile.dataRootSource, 'user-config');

    const fromEnv = resolveConfig(
      [],
      { MOMS_COLLECTIBLE_DATA_DIR: '/tmp/from-env' },
      { userConfigPath: cfgFile }
    );
    assert.equal(fromEnv.dataRoot, '/tmp/from-env');
    assert.equal(fromEnv.dataRootSource, 'env');

    const fromCli = resolveConfig(
      ['--data-dir', '/tmp/from-cli'],
      { MOMS_COLLECTIBLE_DATA_DIR: '/tmp/from-env' },
      { userConfigPath: cfgFile }
    );
    assert.equal(fromCli.dataRoot, '/tmp/from-cli');
    assert.equal(fromCli.dataRootSource, 'cli');

    const fallback = resolveConfig([], {}, { userConfigPath: path.join(tmpDir, 'missing.json') });
    assert.equal(fallback.dataRootSource, 'default-fallback');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP server serves health, collection, media, thumbnails, static assets, and blocks path traversal', async () => {
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-data-'));
  const mediaDir = path.join(tmpData, 'media');
  const thumbsDir = path.join(tmpData, 'cache', 'thumbs');
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });

  const svgBody = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="18"/></svg>';
  const fakeThumb = Buffer.from('RIFF\x00\x00\x00\x00WEBP');
  fs.writeFileSync(path.join(mediaDir, 'test_coin.svg'), svgBody, 'utf8');
  fs.writeFileSync(path.join(mediaDir, 'extra_stamp.svg'), svgBody, 'utf8');
  fs.writeFileSync(path.join(thumbsDir, 'test_coin.webp'), fakeThumb);
  fs.writeFileSync(
    path.join(tmpData, 'collection.json'),
    JSON.stringify({
      title: '测试展厅',
      catalogVersion: { runId: 'run_001', totalItems: 2 },
      items: [
        {
          id: 'coin-1',
          catalogNo: 'T-001',
          category: 'coin',
          title: '测试银币',
          dimensionsMm: { diameter: 39, thickness: 2.4 },
          image: 'test_coin.svg',
          thumb: 'test_coin.webp',
        },
        {
          id: 'cind-1',
          catalogNo: 'C-001',
          category: 'cinderella',
          isNonPostal: true,
          title: '公益贴花',
          dimensionsMm: { width: 100, height: 150, thickness: 0.14 },
          image: 'test_coin.svg',
        },
      ],
    }),
    'utf8'
  );

  const config = resolveConfig(['--data-dir', tmpData], { PORT: '0', HOST: '127.0.0.1' });
  const { server } = createAppServer(config);

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Health endpoint
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.data_root, tmpData);
    assert.equal(health.catalog_run_id, 'run_001');
    assert.equal(health.item_count, 3); // 2 manifest + 1 auto-discovered

    // 2. Collection endpoint
    const colRes = await fetch(`${base}/api/collection`);
    assert.equal(colRes.status, 200);
    const col = await colRes.json();
    assert.equal(col.title, '测试展厅');
    assert.equal(col.items.length, 3);
    assert.equal(col.items[0].dimensionsMm.width, 39);
    assert.equal(col.items[0].dimensionsMm.height, 39);
    assert.equal(col.items[0].imageUrl, '/api/media/test_coin.svg');
    assert.equal(col.items[0].thumbUrl, '/api/thumb/test_coin.webp');
    assert.equal(col.items[1].category, 'cinderella');
    assert.equal(col.items[1].isNonPostal, true);
    assert.equal(col.items[2].category, 'stamp');

    // 3. Valid media streaming
    const mediaRes = await fetch(`${base}/api/media/test_coin.svg`);
    assert.equal(mediaRes.status, 200);
    assert.match(mediaRes.headers.get('content-type') || '', /image\/svg\+xml/);
    assert.equal(await mediaRes.text(), svgBody);

    // 4. Valid thumbnail streaming
    const thumbRes = await fetch(`${base}/api/thumb/test_coin.webp`);
    assert.equal(thumbRes.status, 200);
    assert.match(thumbRes.headers.get('content-type') || '', /image\/webp/);
    assert.deepEqual(Buffer.from(await thumbRes.arrayBuffer()), fakeThumb);

    // 5. Static index.html
    const indexRes = await fetch(`${base}/`);
    assert.equal(indexRes.status, 200);
    assert.match(await indexRes.text(), /母亲的珍藏/);

    // 6. Path traversal protection on both /api/media and /api/thumb
    const trav1 = await fetch(`${base}/api/media/..%2F..%2Fetc%2Fpasswd`);
    assert.ok([400, 403].includes(trav1.status), `Expected 400/403, got ${trav1.status}`);

    const trav2 = await fetch(`${base}/api/media/%2e%2e%2fcollection.json`);
    assert.ok([400, 403].includes(trav2.status), `Expected 400/403, got ${trav2.status}`);

    const trav3 = await fetch(`${base}/api/thumb/..%2F..%2Fcollection.json`);
    assert.ok([400, 403].includes(trav3.status), `Expected 400/403, got ${trav3.status}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

test('buildCollectionFromCatalog maps cover/stamp/cinderella, MV groups, and relatedStampItems', () => {
  const rawCatalog = [
    {
      item_id: 'item_cover',
      filename: 'item_cover.png',
      object_type: '首日封-有图',
      country_region: '美国',
      title_zh: '首日封',
      width_mm: 165,
      height_mm: 93,
      stamps_contained: [{ stamp_key: 'US-1968-6c-Flag', stamp_name: 'Flag', denomination: '6¢', catalog_ref: 'Scott 1338' }],
    },
    {
      item_id: 'item_stamp',
      filename: 'item_stamp.png',
      object_type: '单枚新票',
      country_region: '美国',
      title_zh: '单枚邮票',
      width_mm: 26,
      height_mm: 40,
      stamps_contained: [{ stamp_key: 'US-1968-6c-Flag', stamp_name: 'Flag', denomination: '6¢', catalog_ref: 'Scott 1338' }],
    },
    {
      item_id: 'item_cind',
      filename: 'item_cind.png',
      object_type: '公益贴花-非邮政',
      country_region: '美国',
      title_zh: '公益贴花',
      width_mm: 199,
      height_mm: 285,
      stamps_contained: [{ stamp_key: 'CIND-1999-Easter', stamp_name: 'Easter', denomination: '' }],
    },
    {
      item_id: 'mv_32_01',
      filename: 'mv_32_01.png',
      object_type: '官方邮折',
      country_region: '美国',
      title_zh: '邮折封面',
      width_mm: 150,
      height_mm: 200,
      stamps_contained: [],
    },
    {
      item_id: 'mv_34_01',
      filename: 'mv_34_01.png',
      object_type: '官方邮折',
      country_region: '美国',
      title_zh: '邮折全展开',
      width_mm: 580,
      height_mm: 268,
      stamps_contained: [{ stamp_key: 'US-1968-6c-Flag', stamp_name: 'Flag', denomination: '6¢' }],
    },
  ];

  const ledger = {
    last_run_id: 'run_001',
    updated_at_utc: '2026-12-21T00:00:00Z',
    unique_physical_items_estimate: 4,
    physical_multi_view_groups: [
      {
        group_id: 'MV-01',
        description: 'Folder views',
        primary_item_id: 'mv_34_01',
        all_item_ids: ['mv_32_01', 'mv_34_01'],
      },
    ],
  };

  const syncedFilesSet = new Set(rawCatalog.map((r) => r.filename));
  const result = buildCollectionFromCatalog({ rawCatalog, ledger, groupingSummary: null, csvMap: new Map(), syncedFilesSet });
  const byId = new Map(result.items.map((i) => [i.id, i]));

  assert.equal(result.catalogVersion.runId, 'run_001');
  assert.equal(byId.get('item_cover').category, 'cover');
  assert.equal(byId.get('item_stamp').category, 'stamp');
  assert.equal(byId.get('item_cind').category, 'cinderella');
  assert.equal(byId.get('item_cind').isNonPostal, true);
  assert.equal(byId.get('mv_32_01').denomination, '见全展开视图');
  assert.equal(byId.get('mv_32_01').multiViewGroup.members.length, 2);
  assert.deepEqual(
    byId.get('item_cover').relatedStampItems.map((r) => r.id).sort(),
    ['item_stamp', 'mv_34_01']
  );
});

test('findPythonWithPillow resolves a working Python interpreter with PIL', () => {
  const py = findPythonWithPillow();
  assert.ok(py && typeof py.cmd === 'string' && Array.isArray(py.prefixArgs));
});
