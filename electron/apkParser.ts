import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { AxmlElement, parseAxml } from './axmlParser';
import { ApkMetadata } from './types';

function resolveComponentClass(packageName: string, name: string): string {
  if (!name) return '';
  if (name.startsWith('.')) return `${packageName}${name}`;
  if (!name.includes('.')) return `${packageName}.${name}`;
  return name;
}

function hasLauncherIntentFilter(element: AxmlElement): boolean {
  for (const child of element.children) {
    if (child.tag !== 'intent-filter') continue;
    let hasMain = false;
    let hasLauncher = false;
    for (const item of child.children) {
      if (item.tag === 'action' && item.attributes.name === 'android.intent.action.MAIN') {
        hasMain = true;
      }
      if (
        item.tag === 'category' &&
        item.attributes.name === 'android.intent.category.LAUNCHER'
      ) {
        hasLauncher = true;
      }
    }
    if (hasMain && hasLauncher) return true;
  }
  return false;
}

function scoreIconPath(entryName: string): number {
  const lower = entryName.toLowerCase();
  if (!lower.endsWith('.png') && !lower.endsWith('.webp')) return -1;

  let score = 0;
  if (lower.includes('ic_launcher_round')) score += 90;
  else if (lower.includes('ic_launcher')) score += 100;
  else if (lower.includes('icon') || lower.includes('logo')) score += 50;
  else return -1;

  if (lower.includes('xxxhdpi')) score += 50;
  else if (lower.includes('xxhdpi')) score += 40;
  else if (lower.includes('xhdpi')) score += 30;
  else if (lower.includes('hdpi')) score += 20;
  else if (lower.includes('mdpi')) score += 10;

  if (lower.includes('foreground')) score += 5;
  if (lower.includes('background') || lower.includes('monochrome')) score -= 40;
  if (lower.includes('mipmap')) score += 15;

  return score;
}

export function extractManifestSummary(
  manifestRoot: AxmlElement | null,
  fallbackName: string,
): {
  packageName: string;
  appName: string;
  versionName: string;
  versionCode: string;
  minSdk: string;
  targetSdk: string;
  launchableActivity: string | null;
  activities: string[];
  permissions: string[];
} {
  if (!manifestRoot || manifestRoot.tag !== 'manifest') {
    return {
      packageName: 'unknown.package',
      appName: fallbackName,
      versionName: '1.0',
      versionCode: '1',
      minSdk: '-',
      targetSdk: '-',
      launchableActivity: null,
      activities: [],
      permissions: [],
    };
  }

  const packageName = manifestRoot.attributes.package || 'unknown.package';
  const versionName = manifestRoot.attributes.versionName || '1.0';
  const versionCode = manifestRoot.attributes.versionCode || '1';

  let minSdk = '-';
  let targetSdk = '-';
  let appName = fallbackName;
  let launchableActivity: string | null = null;
  const activities: string[] = [];
  const permissions: string[] = [];

  for (const child of manifestRoot.children) {
    if (child.tag === 'uses-sdk') {
      minSdk = child.attributes.minSdkVersion || minSdk;
      targetSdk = child.attributes.targetSdkVersion || targetSdk;
    } else if (child.tag === 'uses-permission' || child.tag === 'uses-permission-sdk-23') {
      if (child.attributes.name) {
        permissions.push(child.attributes.name);
      }
    } else if (child.tag === 'application') {
      const rawLabel = child.attributes.label;
      if (rawLabel && !rawLabel.startsWith('@0x')) {
        appName = rawLabel;
      }

      for (const appChild of child.children) {
        if (appChild.tag === 'activity') {
          const rawName = appChild.attributes.name || '';
          const fullName = resolveComponentClass(packageName, rawName);
          if (fullName) {
            activities.push(fullName);
            if (!launchableActivity && hasLauncherIntentFilter(appChild)) {
              launchableActivity = fullName;
            }
          }
        } else if (appChild.tag === 'activity-alias') {
          const target = resolveComponentClass(packageName, appChild.attributes.targetActivity || '');
          const aliasName = resolveComponentClass(packageName, appChild.attributes.name || '');
          if (!launchableActivity && hasLauncherIntentFilter(appChild)) {
            launchableActivity = aliasName || target || null;
          }
        }
      }
    }
  }

  return {
    packageName,
    appName,
    versionName,
    versionCode,
    minSdk,
    targetSdk,
    launchableActivity,
    activities,
    permissions,
  };
}

export function inspectApkFile(filePath: string): ApkMetadata {
  const stat = fs.statSync(filePath);
  const fileBuffer = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
  const fileName = path.basename(filePath);
  const fallbackName = path.basename(filePath, path.extname(filePath));

  const zip = new AdmZip(fileBuffer);
  const entries = zip.getEntries();

  const manifestEntry = zip.getEntry('AndroidManifest.xml');
  let manifestRoot: AxmlElement | null = null;
  if (manifestEntry) {
    manifestRoot = parseAxml(manifestEntry.getData());
  }

  const summary = extractManifestSummary(manifestRoot, fallbackName);

  const abiSet = new Set<string>();
  const dexFiles: string[] = [];
  let bestIconEntry: AdmZip.IZipEntry | null = null;
  let bestIconScore = -1;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const name = entry.entryName;

    if (name.startsWith('lib/')) {
      const parts = name.split('/');
      if (parts.length >= 3 && parts[1]) {
        abiSet.add(parts[1]);
      }
    } else if (/^classes\d*\.dex$/i.test(name)) {
      dexFiles.push(name);
    } else if (name.startsWith('res/')) {
      const score = scoreIconPath(name);
      if (score > bestIconScore) {
        bestIconScore = score;
        bestIconEntry = entry;
      }
    }
  }

  let iconDataUrl: string | null = null;
  if (bestIconEntry) {
    const ext = path.extname(bestIconEntry.entryName).toLowerCase();
    const mime = ext === '.webp' ? 'image/webp' : 'image/png';
    const b64 = bestIconEntry.getData().toString('base64');
    iconDataUrl = `data:${mime};base64,${b64}`;
  }

  return {
    id: sha256.slice(0, 16),
    fileName,
    filePath,
    fileSizeBytes: stat.size,
    sha256,
    ...summary,
    abis: Array.from(abiSet).sort(),
    dexFiles: dexFiles.sort(),
    iconDataUrl,
    addedAt: new Date().toISOString(),
  };
}
