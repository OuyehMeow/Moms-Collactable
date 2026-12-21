# 母亲的珍藏 — 邮票与钱币陈列案 (Mom's Collectible Showcase)

一个仿博物馆黑色天鹅绒陈列桌的个人邮票与钱币数字展厅 Web 应用，零外部前端 CDN 依赖，零运行时 npm 依赖，开箱即支持本地运行与 Home NAS（Docker Compose）部署。

## 核心体验

1. **固定黑色天鹅绒顶视桌面**：纯正哑光黑丝绒纹理与柔和顶部博物馆聚光氛围，零球体几何畸变。
2. **相对物理尺寸整齐陈列**：按 `dimensionsMm`（毫米）统一换算像素比例（`pxPerMm`），硬币直径与邮票幅面保持真实相对大小，平衡行列排布。
3. **悬停微浮起选中**：鼠标掠过物件时，展品优雅上浮、脱离桌面接触阴影并微提亮。
4. **前景放大 + 背景完全虚化 + 博物馆信息板**：点击展品后平滑拉至前景，背景桌面全面虚化；右侧展开哑光黑金细线展品信息板（编号、年代、发行地、面值、材质工艺、尺寸、品相、说明与来源）。长按鼠标左键（静止长按或拖拽均可）可在三维光影下微微转动观赏（无需真实 3D 扫描）。
5. **无限环绕桌面**：物件超出屏幕范围时，鼠标移至屏幕任意边缘即平滑向该方向滚动（支持四角斜向移动）；滚出某一侧后自然衔接回“另一端”的展品，形成无接缝环绕陈列。同时也支持滚轮、触摸拖拽与方向键/WASD 浏览。

## 快速开始

- **本地开发**（生成外部示例数据并启动）：
  ```bash
  npm run seed:demo
  npm start
  ```
  浏览器打开 `http://localhost:8000`。
- **Docker Compose / Home NAS**：
  详见 [STARTUP_GUIDE.md](./STARTUP_GUIDE.md)。
- **从 Google Drive 同步真实藏品**：
  ```bash
  node scripts/sync_from_gdrive.mjs <FOLDER_ID_OR_URL>
  ```
- **运行自动化测试**：
  ```bash
  npm test
  ```

## 架构说明（Method in the Cloud, Data at Local）

Git 仓库仅保留代码、模板与文档；所有藏品图片与 `collection.json` 目录存放在仓库外部的 `DATA_ROOT` 目录中。详见 [AGENTS.md](./AGENTS.md)。
