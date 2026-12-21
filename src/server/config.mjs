import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, '..', '..');
export const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
export const USER_CONFIG_PATH = path.join(
  os.homedir(),
  '.config',
  'moms-collectible',
  'config.json'
);

/**
 * Parse `--data-dir <path>` or `--data-dir=<path>` from CLI argv.
 */
function parseCliDataDir(argv = []) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--data-dir' && typeof argv[i + 1] === 'string' && argv[i + 1].trim()) {
      return argv[i + 1].trim();
    }
    if (arg.startsWith('--data-dir=')) {
      const value = arg.slice('--data-dir='.length).trim();
      if (value) return value;
    }
  }
  return null;
}

/**
 * Read user-local config file if present. Returns null on missing/invalid JSON.
 */
function readUserConfig(configPath = USER_CONFIG_PATH) {
  try {
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Expand leading `~/` to the user's home directory.
 */
function expandHome(targetPath) {
  if (!targetPath) return targetPath;
  if (targetPath === '~') return os.homedir();
  if (targetPath.startsWith('~/') || targetPath.startsWith('~\\')) {
    return path.join(os.homedir(), targetPath.slice(2));
  }
  return targetPath;
}

/**
 * Resolve runtime configuration.
 * DATA_ROOT precedence:
 *   1. CLI flag `--data-dir <path>`
 *   2. Env var `MOMS_COLLECTIBLE_DATA_DIR`
 *   3. User config `~/.config/moms-collectible/config.json` (`dataDir`)
 *   4. Fallback `~/.local/share/moms-collectible`
 */
export function resolveConfig(argv = process.argv.slice(2), env = process.env, options = {}) {
  const userConfigPath = options.userConfigPath || USER_CONFIG_PATH;
  const cliDataDir = parseCliDataDir(argv);
  const envDataDir = env.MOMS_COLLECTIBLE_DATA_DIR?.trim() || null;
  const userConfig = readUserConfig(userConfigPath);
  const fileDataDir =
    typeof userConfig?.dataDir === 'string' && userConfig.dataDir.trim()
      ? userConfig.dataDir.trim()
      : null;

  let dataRootSource = 'default-fallback';
  let chosenDataDir = path.join(os.homedir(), '.local', 'share', 'moms-collectible');

  if (cliDataDir) {
    chosenDataDir = cliDataDir;
    dataRootSource = 'cli';
  } else if (envDataDir) {
    chosenDataDir = envDataDir;
    dataRootSource = 'env';
  } else if (fileDataDir) {
    chosenDataDir = fileDataDir;
    dataRootSource = 'user-config';
  }

  const dataRoot = path.resolve(expandHome(chosenDataDir));
  const rawPort = Number.parseInt(env.PORT ?? '8000', 10);
  const port = Number.isFinite(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 8000;
  const host = env.HOST?.trim() || '0.0.0.0';
  const gdriveFolderId =
    env.GDRIVE_FOLDER_ID?.trim() ||
    (typeof userConfig?.gdriveFolderId === 'string' ? userConfig.gdriveFolderId.trim() : '');

  return {
    dataRoot,
    dataRootSource,
    mediaDir: path.join(dataRoot, 'media'),
    cacheDir: path.join(dataRoot, 'cache'),
    manifestPath: path.join(dataRoot, 'collection.json'),
    publicDir: PUBLIC_DIR,
    repoRoot: REPO_ROOT,
    port,
    host,
    gdriveFolderId,
  };
}
