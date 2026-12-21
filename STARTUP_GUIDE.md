# STARTUP_GUIDE.md — 部署、迁移与藏品替换指南

本应用遵循 **“Method in the Cloud, Data at Local”** 架构：仓库只保存代码与模板，所有图片与展览元数据统一存放在外部 `DATA_ROOT` 目录中（容器内挂载为 `/data`）。

---

## 1. Docker Compose / Home NAS 部署（推荐）

适用于 Synology DSM、TrueNAS Scale、Unraid、QNAP 或任何 Linux 家庭服务器：

```bash
cp .env.example .env
# 可按需编辑 .env 中的 PORT 与 HOST_DATA_DIR（例如 /volume1/collectibles）
mkdir -p ./local_data/media ./local_data/cache
docker compose up -d --build
```

- 服务监听统一端口：`http://<NAS-IP>:8000`（默认 `PORT=8000`）
- 健康检查：`GET http://<NAS-IP>:8000/api/health`
- 数据卷权限：镜像内运行用户为非 root `UID 1000 / GID 1000`（如 NAS 目录权限受限，可执行 `chown -R 1000:1000 <HOST_DATA_DIR>`）。

---

## 2. 本地开发快速启动（无需 Docker）

需要 Node.js 22+（零 npm 外部依赖）：

```bash
# 方式 A：通过环境变量指定外部数据目录
export MOMS_COLLECTIBLE_DATA_DIR="$HOME/moms-collectible-data"
npm run seed:demo
npm start

# 方式 B：通过命令行参数指定
node scripts/seed_demo_data.mjs --data-dir "$HOME/moms-collectible-data"
node src/server/index.mjs --data-dir "$HOME/moms-collectible-data"

# 方式 C：写入用户级配置文件（推荐）
mkdir -p ~/.config/moms-collectible
echo '{"dataDir": "/absolute/path/to/moms-collectible-data"}' > ~/.config/moms-collectible/config.json
npm run seed:demo
npm start
```

`DATA_ROOT` 解析优先级：
1. `--data-dir <path>`
2. 环境变量 `MOMS_COLLECTIBLE_DATA_DIR`
3. `~/.config/moms-collectible/config.json` 中的 `dataDir`
4. 默认回退 `~/.local/share/moms-collectible`

---

## 3. 数据备份与 NAS 迁移

所有持久化数据均位于唯一的 `DATA_ROOT` 目录：

```text
<DATA_ROOT>/
  collection.json   # 展品列表与博物馆信息板文案
  media/            # 抠图后的 PNG / WEBP / JPG / SVG 展品图像
  cache/            # 缓存目录
```

迁移到新机器或 NAS 时，只需：
1. 打包并拷贝 `<DATA_ROOT>` 目录到新设备（例如 `/volume1/docker/moms-collectible/data`）；
2. 在新设备拉取本仓库，设置 `.env` 中 `HOST_DATA_DIR` 指向该目录；
3. 执行 `docker compose up -d --build`。

---

## 4. 替换为 Google Drive 中的真实藏品

应用已内置 Google Drive 同步脚本（使用已登录的 `gdrive` CLI）与透明抠图工具（Python 3 + Pillow）：

```bash
# 1. 将 Google Drive 文件夹里的图片同步到 <DATA_ROOT>/media/
#    并保留现有 collection.json 中已填写的文字说明（或自动为新文件生成默认展品项）
node scripts/sync_from_gdrive.mjs <GDRIVE_FOLDER_ID_OR_URL>

# 2. （可选）对黑底/纯底实拍照片做精确圆币/方孔钱/邮票锯齿抠图
python3 scripts/cutout_specimen.py \
  --input <raw_photo.jpg> \
  --output <DATA_ROOT>/media/specimen.png \
  --mode coin   # 可选: coin | cash-coin | stamp
```

> 提示：即使不手动编辑 `collection.json`，后端也会自动发现 `<DATA_ROOT>/media/` 下新增的图片文件（`.png` / `.jpg` / `.jpeg` / `.webp` / `.svg`），以默认元数据立即呈现在黑色天鹅绒陈列桌上。之后随时参照 `collection.example.json` 补全尺寸、年代与展品说明即可。

---

## 5. Firebase Hosting 静态部署（复用现有项目多站点 + Squarespace 子域名）

本应用支持零后端纯静态导出（图片转为透明 WebP 压缩，体积缩减约 5–7 倍，大幅节省免费额度带宽），并通过独立 `target`（`moms-collection`）部署，**不会覆盖原有主站**。

### 5.1 绑定项目与独立站点
```bash
npm install -g firebase-tools
firebase login

# 复制模板并填入你的 Firebase 项目 ID 和独立 Site ID（默认站点或新建站点均可）
cp .firebaserc.example .firebaserc
# 或使用命令绑定 target：
firebase target:apply hosting moms-collection <YOUR_FIREBASE_SITE_ID>
```

### 5.2 在本机导入、构建静态包并发布
```bash
# 1. 拉取仓库（纯代码，不含图片）
git clone https://github.com/OuyehMeow/Moms-Collactable.git
cd Moms-Collactable

# 2. 将 Google Drive 的 processed/ 文件夹下载或通过 Google Drive Desktop 同步到本机任意目录，
#    然后运行零依赖本地导入脚本（自动写入外部 DATA_ROOT，不污染仓库）：
npm run import:local -- "/path/to/processed" --replace

# 3. （强烈推荐）安装 Pillow，将 ~248 MB 原图 PNG 压缩为 ~24 MB 高清透明 WebP
pip3 install pillow

# 4. 生成 Firebase 静态部署包（输出到 ./dist-firebase，已在 .gitignore 中忽略）
npm run build:firebase

# 5. 登录并绑定你的 Firebase 项目与独立站点，仅部署 moms-collection（不影响主站）
npm install -g firebase-tools
firebase login
cp .firebaserc.example .firebaserc
firebase target:apply hosting moms-collection <YOUR_FIREBASE_SITE_ID>
firebase deploy --only hosting:moms-collection
```

> 之后若有新扫描批次，只需再次执行第 2、4、5 步（无需 `--replace` 即可按文件大小与时间增量更新）。

### 5.3 绑定 Squarespace 自定义子域名（如 `moms-collection.<yourdomain>`）
1. 在 **Firebase Console → Hosting → 目标站点 → Add custom domain** 输入完整子域名（如 `moms-collection.wanghexu.com`）。
2. 在 **Squarespace → Domains → 域名 → DNS Settings → Custom Records** 按 Firebase 提示新增记录：
   - **Host** 只填子域名前缀（如 `moms-collection`），**不要改动**原有的 `@` / `www` 记录。
   - **Type / Data** 原样粘贴 Firebase 给出的 `TXT` / `A`（或 `CNAME`）值并保存。
3. 回到 Firebase 等待 DNS 验证与 HTTPS 证书自动签发完成即可公开访问。

