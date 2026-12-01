import fs from 'node:fs';
import path from 'node:path';
import { inspectApkFile } from './apkParser';
import { getDroidDeckHome } from './runtimeManager';
import { ApkMetadata } from './types';

function getLibraryDir(): string {
  const dir = path.join(getDroidDeckHome(), 'library');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getIndexPath(): string {
  return path.join(getLibraryDir(), 'index.json');
}

export function loadApkLibrary(): ApkMetadata[] {
  const indexPath = getIndexPath();
  if (!fs.existsSync(indexPath)) return [];
  try {
    const raw = fs.readFileSync(indexPath, 'utf8');
    const items = JSON.parse(raw) as ApkMetadata[];
    return items.filter((item) => fs.existsSync(item.filePath));
  } catch {
    return [];
  }
}

function saveApkLibrary(items: ApkMetadata[]): void {
  fs.writeFileSync(getIndexPath(), JSON.stringify(items, null, 2), 'utf8');
}

export function importApkToLibrary(sourcePath: string): ApkMetadata {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`APK file not found: ${sourcePath}`);
  }
  const metadata = inspectApkFile(sourcePath);
  const library = loadApkLibrary();

  const destApkPath = path.join(getLibraryDir(), `${metadata.id}-${metadata.fileName}`);
  if (path.resolve(sourcePath) !== path.resolve(destApkPath)) {
    fs.copyFileSync(sourcePath, destApkPath);
    metadata.filePath = destApkPath;
  }

  const filtered = library.filter((item) => item.id !== metadata.id);
  const updated = [metadata, ...filtered];
  saveApkLibrary(updated);
  return metadata;
}

export function removeApkFromLibrary(id: string): ApkMetadata[] {
  const library = loadApkLibrary();
  const target = library.find((item) => item.id === id);
  if (target && target.filePath.startsWith(getLibraryDir())) {
    fs.rmSync(target.filePath, { force: true });
  }
  const updated = library.filter((item) => item.id !== id);
  saveApkLibrary(updated);
  return updated;
}
