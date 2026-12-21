# AGENTS.md — Moms-Collactable

## Architectural Invariant: Method in the Cloud, Data at Local

This repository stores **method only**: source code, scripts, schemas, config templates (`*.example.*`), tests, and documentation.

- **NEVER** commit raw collection media (`*.png`, `*.jpg`, `*.jpeg`, `*.webp`, `*.tif`, `*.raw`, etc.), runtime manifests (`collection.json`), caches, local data directories (`data/`, `local_data/`), or secrets (`.env`).
- **NEVER** hardcode machine-specific absolute paths in committed code. Always resolve `DATA_ROOT` via `src/server/config.mjs`:
  1. CLI flag `--data-dir <path>`
  2. Environment variable `MOMS_COLLECTIBLE_DATA_DIR`
  3. User-local config `~/.config/moms-collectible/config.json` (`{ "dataDir": "..." }`)
  4. Fallback outside the repo (`~/.local/share/moms-collectible`)

## External `DATA_ROOT` Layout

```text
<DATA_ROOT>/
  collection.json   # Exhibition manifest & museum placard metadata
  media/            # Cutout PNG/WEBP/JPG/SVG specimen images (served at /api/media/*)
  cache/            # Optional derived thumbnails or temporary sync staging
```

## Pre-Commit Hygiene Gate

Before every commit or push:
1. Run `npm test` and confirm zero failures.
2. Check `git status` to verify zero media files, zero `data/`/`local_data/` directories, and zero `.env` files are staged.
3. Ensure no hardcoded user paths were introduced into source files.
