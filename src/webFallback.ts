/**
 * Browser-safe ZIP + AXML binary manifest parser for running DroidDeck on GitHub Pages
 * without Node.js or Electron.
 */
import type {
  ApkMetadata,
  DeviceDisplayInfo,
  EmulatorLaunchOptions,
  InstalledAppInfo,
  ProvisionProgress,
  RuntimeEnvironment,
} from '../electron/types';

interface AxmlNode {
  tag: string;
  attributes: Record<string, string>;
  children: AxmlNode[];
}

function readUtf8Length(view: DataView, offset: number): { length: number; next: number } {
  const first = view.getUint8(offset);
  if ((first & 0x80) !== 0) {
    const second = view.getUint8(offset + 1);
    return { length: ((first & 0x7f) << 8) | second, next: offset + 2 };
  }
  return { length: first, next: offset + 1 };
}

function readUtf16Length(view: DataView, offset: number): { length: number; next: number } {
  const first = view.getUint16(offset, true);
  if ((first & 0x8000) !== 0) {
    const second = view.getUint16(offset + 2, true);
    return { length: ((first & 0x7fff) << 16) | second, next: offset + 4 };
  }
  return { length: first, next: offset + 2 };
}

function parseBrowserAxml(bytes: Uint8Array): AxmlNode | null {
  if (bytes.length < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0, true) !== 0x0003) return null;

  const utf8Decoder = new TextDecoder('utf-8');
  const utf16Decoder = new TextDecoder('utf-16le');
  let offset = view.getUint16(2, true);
  let strings: string[] = [];
  const stack: AxmlNode[] = [];
  let root: AxmlNode | null = null;

  while (offset + 8 <= bytes.length) {
    const chunkType = view.getUint16(offset, true);
    const headerSize = view.getUint16(offset + 2, true);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkSize < 8 || offset + chunkSize > bytes.length) break;

    if (chunkType === 0x0001) {
      const stringCount = view.getUint32(offset + 8, true);
      const flags = view.getUint32(offset + 16, true);
      const stringsStart = view.getUint32(offset + 20, true);
      const isUtf8 = (flags & (1 << 8)) !== 0;
      const offsetsBase = offset + headerSize;
      const dataBase = offset + stringsStart;
      strings = new Array(stringCount);

      for (let i = 0; i < stringCount; i++) {
        const rel = view.getUint32(offsetsBase + i * 4, true);
        let pos = dataBase + rel;
        if (pos >= bytes.length) {
          strings[i] = '';
          continue;
        }
        if (isUtf8) {
          const ch = readUtf8Length(view, pos);
          const bt = readUtf8Length(view, ch.next);
          pos = bt.next;
          strings[i] = utf8Decoder.decode(bytes.subarray(pos, Math.min(pos + bt.length, bytes.length)));
        } else {
          const ch = readUtf16Length(view, pos);
          pos = ch.next;
          strings[i] = utf16Decoder.decode(
            bytes.subarray(pos, Math.min(pos + ch.length * 2, bytes.length)),
          );
        }
      }
    } else if (chunkType === 0x0102) {
      const ext = offset + headerSize;
      if (ext + 20 <= offset + chunkSize) {
        const nameIdx = view.getInt32(ext + 4, true);
        const attrStart = view.getUint16(ext + 8, true);
        const attrSize = view.getUint16(ext + 10, true);
        const attrCount = view.getUint16(ext + 12, true);
        const tag = nameIdx >= 0 && nameIdx < strings.length ? strings[nameIdx] : 'unknown';
        const attributes: Record<string, string> = {};

        for (let i = 0; i < attrCount; i++) {
          const aOff = ext + attrStart + i * attrSize;
          if (aOff + 20 > offset + chunkSize) break;
          const attrNameIdx = view.getInt32(aOff + 4, true);
          const rawIdx = view.getInt32(aOff + 8, true);
          const dataType = view.getUint8(aOff + 15);
          const data = view.getInt32(aOff + 16, true);
          const attrName =
            attrNameIdx >= 0 && attrNameIdx < strings.length ? strings[attrNameIdx] : `attr_${i}`;

          if (rawIdx >= 0 && rawIdx < strings.length) {
            attributes[attrName] = strings[rawIdx];
          } else if (dataType === 0x03 && data >= 0 && data < strings.length) {
            attributes[attrName] = strings[data];
          } else if (dataType === 0x12) {
            attributes[attrName] = data !== 0 ? 'true' : 'false';
          } else if (dataType === 0x10) {
            attributes[attrName] = String(data | 0);
          } else if (dataType === 0x11) {
            attributes[attrName] = `0x${(data >>> 0).toString(16)}`;
          } else if (dataType === 0x01) {
            attributes[attrName] = `@0x${(data >>> 0).toString(16)}`;
          } else {
            attributes[attrName] = String(data >>> 0);
          }
        }

        const node: AxmlNode = { tag, attributes, children: [] };
        if (stack.length > 0) stack[stack.length - 1].children.push(node);
        else root = node;
        stack.push(node);
      }
    } else if (chunkType === 0x0103) {
      stack.pop();
    }

    offset += chunkSize;
  }
  return root;
}

interface ZipEntryRecord {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readZipCentralDirectory(bytes: Uint8Array): ZipEntryRecord[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid APK/ZIP archive (EOCD not found)');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  let ptr = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntryRecord[] = [];

  for (let i = 0; i < totalEntries && ptr + 46 <= bytes.length; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    entries.push({ name, compressionMethod, compressedSize, localHeaderOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function extractZipEntry(bytes: Uint8Array, entry: ZipEntryRecord): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lh = entry.localHeaderOffset;
  if (view.getUint32(lh, true) !== 0x04034b50) {
    throw new Error(`Corrupt local header for ${entry.name}`);
  }
  const nameLen = view.getUint16(lh + 26, true);
  const extraLen = view.getUint16(lh + 28, true);
  const dataStart = lh + 30 + nameLen + extraLen;
  const slice = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  if (entry.compressionMethod === 0) {
    return slice;
  }
  if (entry.compressionMethod === 8 && typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([new Uint8Array(slice)])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }
  throw new Error(`Unsupported ZIP compression method ${entry.compressionMethod}`);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function inspectBrowserApkFile(file: File): Promise<ApkMetadata> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const hashBuf = await crypto.subtle.digest('SHA-256', buf);
  const sha256 = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const entries = readZipCentralDirectory(bytes);
  const manifestEntry = entries.find((e) => e.name === 'AndroidManifest.xml');
  let root: AxmlNode | null = null;
  if (manifestEntry) {
    const manifestBytes = await extractZipEntry(bytes, manifestEntry);
    root = parseBrowserAxml(manifestBytes);
  }

  const fallbackName = file.name.replace(/\.apk$/i, '');
  let packageName = 'unknown.package';
  let versionName = '1.0';
  let versionCode = '1';
  let minSdk = '-';
  let targetSdk = '-';
  let appName = fallbackName;
  let launchableActivity: string | null = null;
  const activities: string[] = [];
  const permissions: string[] = [];

  if (root && root.tag === 'manifest') {
    packageName = root.attributes.package || packageName;
    versionName = root.attributes.versionName || versionName;
    versionCode = root.attributes.versionCode || versionCode;

    for (const child of root.children) {
      if (child.tag === 'uses-sdk') {
        minSdk = child.attributes.minSdkVersion || minSdk;
        targetSdk = child.attributes.targetSdkVersion || targetSdk;
      } else if (child.tag === 'uses-permission' || child.tag === 'uses-permission-sdk-23') {
        if (child.attributes.name) permissions.push(child.attributes.name);
      } else if (child.tag === 'application') {
        if (child.attributes.label && !child.attributes.label.startsWith('@0x')) {
          appName = child.attributes.label;
        }
        for (const appChild of child.children) {
          if (appChild.tag === 'activity') {
            const raw = appChild.attributes.name || '';
            const full = raw.startsWith('.')
              ? `${packageName}${raw}`
              : raw.includes('.')
                ? raw
                : `${packageName}.${raw}`;
            if (full) activities.push(full);
            const isLauncher = appChild.children.some(
              (c) =>
                c.tag === 'intent-filter' &&
                c.children.some(
                  (i) => i.tag === 'action' && i.attributes.name === 'android.intent.action.MAIN',
                ) &&
                c.children.some(
                  (i) =>
                    i.tag === 'category' &&
                    i.attributes.name === 'android.intent.category.LAUNCHER',
                ),
            );
            if (isLauncher && !launchableActivity) launchableActivity = full;
          }
        }
      }
    }
  }

  const abiSet = new Set<string>();
  const dexFiles: string[] = [];
  let bestIcon: ZipEntryRecord | null = null;
  let bestScore = -1;

  for (const e of entries) {
    if (e.name.startsWith('lib/')) {
      const parts = e.name.split('/');
      if (parts.length >= 3 && parts[1]) abiSet.add(parts[1]);
    } else if (/^classes\d*\.dex$/i.test(e.name)) {
      dexFiles.push(e.name);
    } else if (e.name.startsWith('res/') && /\.(png|webp)$/i.test(e.name)) {
      const lower = e.name.toLowerCase();
      if (lower.includes('ic_launcher') || lower.includes('icon')) {
        let s = lower.includes('ic_launcher') ? 100 : 50;
        if (lower.includes('xxxhdpi')) s += 50;
        else if (lower.includes('xxhdpi')) s += 40;
        else if (lower.includes('xhdpi')) s += 30;
        if (s > bestScore) {
          bestScore = s;
          bestIcon = e;
        }
      }
    }
  }

  let iconDataUrl: string | null = null;
  if (bestIcon) {
    try {
      const iconBytes = await extractZipEntry(bytes, bestIcon);
      const mime = bestIcon.name.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
      iconDataUrl = `data:${mime};base64,${uint8ToBase64(iconBytes)}`;
    } catch {
      // ignore icon decode failure
    }
  }

  return {
    id: sha256.slice(0, 16),
    fileName: file.name,
    filePath: file.name,
    fileSizeBytes: file.size,
    sha256,
    packageName,
    appName,
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    launchableActivity,
    activities,
    permissions,
    abis: Array.from(abiSet).sort(),
    dexFiles: dexFiles.sort(),
    iconDataUrl,
    addedAt: new Date().toISOString(),
  };
}

export const isBrowserHostedMode = (): boolean =>
  typeof window !== 'undefined' && !window.droiddeck;

export function ensureBrowserBridge(): void {
  if (typeof window === 'undefined' || window.droiddeck) return;

  const STORAGE_KEY = 'droiddeck_web_library_v1';
  const fileMap = new Map<string, File>();

  const loadLib = (): ApkMetadata[] => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ApkMetadata[]) : [];
    } catch {
      return [];
    }
  };

  const saveLib = (items: ApkMetadata[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // ignore quota error
    }
  };

  const pickFileDialog = (): Promise<File | null> =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.apk';
      input.onchange = () => resolve(input.files?.[0] || null);
      input.click();
    });

  const webEnv: RuntimeEnvironment = {
    sdkRoot: 'Web Mode (Desktop App required for QEMU/AOSP)',
    adbPath: null,
    emulatorPath: null,
    sdkManagerPath: null,
    avdManagerPath: null,
    javaPath: null,
    scrcpyPath: null,
    hasHypervisor: false,
    hostRamGb: 0,
    avds: [],
    devices: [],
    recommendedSystemImage: 'system-images;android-34;google_apis;x86_64',
  };

  window.droiddeck = {
    getPathForFile: (file: File) => {
      fileMap.set(file.name, file);
      return file.name;
    },
    getEnvironment: async () => webEnv,
    provisionRuntime: async (_img: string, _avd: string) => {
      throw new Error(
        'Full Android OS virtualization requires running DroidDeck Desktop locally via Electron.',
      );
    },
    createAvd: async () => webEnv,
    launchEmulator: async (_opts: EmulatorLaunchOptions) => {
      throw new Error(
        'Clone the GitHub repo and run "npm start" on Windows to boot the hardware-accelerated Android OS emulator.',
      );
    },
    stopEmulator: async () => {},
    connectAdb: async () => 'ADB bridge requires DroidDeck Desktop.',
    getLibrary: async () => loadLib(),
    pickAndImportApk: async () => {
      const file = await pickFileDialog();
      if (!file) return null;
      const meta = await inspectBrowserApkFile(file);
      const updated = [meta, ...loadLib().filter((x) => x.id !== meta.id)];
      saveLib(updated);
      return meta;
    },
    importApkPath: async (fileName: string) => {
      const file = fileMap.get(fileName);
      if (!file) throw new Error('File handle not found in browser drop.');
      const meta = await inspectBrowserApkFile(file);
      const updated = [meta, ...loadLib().filter((x) => x.id !== meta.id)];
      saveLib(updated);
      return meta;
    },
    removeApk: async (id: string) => {
      const updated = loadLib().filter((x) => x.id !== id);
      saveLib(updated);
      return updated;
    },
    installApk: async () => 'Web Mode inspected APK manifest.',
    launchApp: async () => 'Web Mode inspected APK manifest.',
    forceStopApp: async () => {},
    uninstallApp: async () => 'N/A',
    listPackages: async (): Promise<InstalledAppInfo[]> => [],
    getDisplayInfo: async (): Promise<DeviceDisplayInfo> => ({
      width: 1080,
      height: 2400,
      density: 420,
    }),
    captureFrame: async () => '',
    saveScreenshot: async () => null,
    tap: async () => {},
    swipe: async () => {},
    keyEvent: async () => {},
    inputText: async () => {},
    setOrientation: async () => {},
    runShell: async () => 'ADB Shell is available in the DroidDeck Electron Desktop app.',
    startLogcat: async () => {},
    stopLogcat: async () => {},
    onProvisionProgress: (_cb: (p: ProvisionProgress) => void) => () => {},
    onEmulatorLog: () => () => {},
    onEmulatorExit: () => () => {},
    onLogcatLines: () => () => {},
  };
}
