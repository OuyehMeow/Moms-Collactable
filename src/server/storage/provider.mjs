import { LocalStorageProvider } from './localProvider.mjs';

/**
 * Base StorageProvider contract documenting the required adapter methods.
 */
export class StorageProvider {
  async getCollection() {
    throw new Error('Not implemented: getCollection');
  }

  async resolveMediaFile(_relPath) {
    throw new Error('Not implemented: resolveMediaFile');
  }

  async getHealth() {
    throw new Error('Not implemented: getHealth');
  }
}

/**
 * Factory creating the active StorageProvider from resolved config.
 */
export function createStorageProvider(config) {
  return new LocalStorageProvider(config);
}
