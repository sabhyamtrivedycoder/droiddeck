import AdmZip from 'adm-zip';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAxml } from '../electron/axmlParser';
import { extractManifestSummary, inspectApkFile } from '../electron/apkParser';
import { buildEmulatorArgs } from '../electron/runtimeManager';

/**
 * Builds a minimal valid Android Binary XML (AXML) buffer for testing manifest parsing.
 */
function buildMockAxmlBuffer(): Buffer {
  const strings = [
    'manifest',
    'package',
    'com.sabhyam.demo',
    'versionName',
    '2.4.1',
    'versionCode',
    'uses-sdk',
    'minSdkVersion',
    'targetSdkVersion',
    'uses-permission',
    'name',
    'android.permission.INTERNET',
    'application',
    'label',
    'Demo Droid App',
    'activity',
    '.MainActivity',
    'intent-filter',
    'action',
    'android.intent.action.MAIN',
    'category',
    'android.intent.category.LAUNCHER',
  ];

  // Encode UTF-8 string pool
  const encodedStrings: Buffer[] = [];
  const offsets: number[] = [];
  let cursor = 0;
  for (const s of strings) {
    const strBytes = Buffer.from(s, 'utf8');
    const entry = Buffer.concat([
      Buffer.from([s.length, strBytes.length]),
      strBytes,
      Buffer.from([0]),
    ]);
    offsets.push(cursor);
    encodedStrings.push(entry);
    cursor += entry.length;
  }

  const stringData = Buffer.concat(encodedStrings);
  const padLen = (4 - (stringData.length % 4)) % 4;
  const paddedStringData = Buffer.concat([stringData, Buffer.alloc(padLen)]);

  const poolHeaderSize = 28;
  const offsetsBuf = Buffer.alloc(strings.length * 4);
  offsets.forEach((off, idx) => offsetsBuf.writeUInt32LE(off, idx * 4));
  const stringsStart = poolHeaderSize + offsetsBuf.length;
  const poolSize = stringsStart + paddedStringData.length;

  const poolHeader = Buffer.alloc(poolHeaderSize);
  poolHeader.writeUInt16LE(0x0001, 0); // RES_STRING_POOL_TYPE
  poolHeader.writeUInt16LE(poolHeaderSize, 2);
  poolHeader.writeUInt32LE(poolSize, 4);
  poolHeader.writeUInt32LE(strings.length, 8);
  poolHeader.writeUInt32LE(0, 12); // styleCount
  poolHeader.writeUInt32LE(1 << 8, 16); // UTF-8 flag
  poolHeader.writeUInt32LE(stringsStart, 20);
  poolHeader.writeUInt32LE(0, 24);
  const stringPoolChunk = Buffer.concat([poolHeader, offsetsBuf, paddedStringData]);

  const strIdx = (val: string) => strings.indexOf(val);

  const startElem = (
    tag: string,
    attrs: Array<{ name: string; raw?: string; type: number; data: number }>,
  ): Buffer => {
    const attrSize = 20;
    const extBase = 20;
    const chunkSize = 16 + extBase + attrs.length * attrSize;
    const buf = Buffer.alloc(chunkSize);
    buf.writeUInt16LE(0x0102, 0);
    buf.writeUInt16LE(16, 2);
    buf.writeUInt32LE(chunkSize, 4);
    buf.writeUInt32LE(1, 8);
    buf.writeInt32LE(-1, 12);

    buf.writeInt32LE(-1, 16); // ns
    buf.writeInt32LE(strIdx(tag), 20);
    buf.writeUInt16LE(extBase, 24);
    buf.writeUInt16LE(attrSize, 26);
    buf.writeUInt16LE(attrs.length, 28);

    attrs.forEach((a, i) => {
      const off = 16 + extBase + i * attrSize;
      buf.writeInt32LE(-1, off);
      buf.writeInt32LE(strIdx(a.name), off + 4);
      buf.writeInt32LE(a.raw !== undefined ? strIdx(a.raw) : -1, off + 8);
      buf.writeUInt16LE(8, off + 12);
      buf.writeUInt8(0, off + 14);
      buf.writeUInt8(a.type, off + 15);
      buf.writeInt32LE(a.data, off + 16);
    });
    return buf;
  };

  const endElem = (tag: string): Buffer => {
    const buf = Buffer.alloc(24);
    buf.writeUInt16LE(0x0103, 0);
    buf.writeUInt16LE(16, 2);
    buf.writeUInt32LE(24, 4);
    buf.writeUInt32LE(1, 8);
    buf.writeInt32LE(-1, 12);
    buf.writeInt32LE(-1, 16);
    buf.writeInt32LE(strIdx(tag), 20);
    return buf;
  };

  const bodyChunks = Buffer.concat([
    stringPoolChunk,
    startElem('manifest', [
      { name: 'package', raw: 'com.sabhyam.demo', type: 0x03, data: strIdx('com.sabhyam.demo') },
      { name: 'versionName', raw: '2.4.1', type: 0x03, data: strIdx('2.4.1') },
      { name: 'versionCode', type: 0x10, data: 42 },
    ]),
    startElem('uses-sdk', [
      { name: 'minSdkVersion', type: 0x10, data: 24 },
      { name: 'targetSdkVersion', type: 0x10, data: 34 },
    ]),
    endElem('uses-sdk'),
    startElem('uses-permission', [
      {
        name: 'name',
        raw: 'android.permission.INTERNET',
        type: 0x03,
        data: strIdx('android.permission.INTERNET'),
      },
    ]),
    endElem('uses-permission'),
    startElem('application', [
      { name: 'label', raw: 'Demo Droid App', type: 0x03, data: strIdx('Demo Droid App') },
    ]),
    startElem('activity', [
      { name: 'name', raw: '.MainActivity', type: 0x03, data: strIdx('.MainActivity') },
    ]),
    startElem('intent-filter', []),
    startElem('action', [
      {
        name: 'name',
        raw: 'android.intent.action.MAIN',
        type: 0x03,
        data: strIdx('android.intent.action.MAIN'),
      },
    ]),
    endElem('action'),
    startElem('category', [
      {
        name: 'name',
        raw: 'android.intent.category.LAUNCHER',
        type: 0x03,
        data: strIdx('android.intent.category.LAUNCHER'),
      },
    ]),
    endElem('category'),
    endElem('intent-filter'),
    endElem('activity'),
    endElem('application'),
    endElem('manifest'),
  ]);

  const rootHeader = Buffer.alloc(8);
  rootHeader.writeUInt16LE(0x0003, 0); // RES_XML_TYPE
  rootHeader.writeUInt16LE(8, 2);
  rootHeader.writeUInt32LE(8 + bodyChunks.length, 4);

  return Buffer.concat([rootHeader, bodyChunks]);
}

describe('APK binary manifest parser', () => {
  it('decodes AXML binary manifest and extracts package, SDK, permissions, and launcher activity', () => {
    const axml = buildMockAxmlBuffer();
    const parsed = parseAxml(axml);
    expect(parsed).not.toBeNull();

    const summary = extractManifestSummary(parsed, 'fallback');
    expect(summary.packageName).toBe('com.sabhyam.demo');
    expect(summary.appName).toBe('Demo Droid App');
    expect(summary.versionName).toBe('2.4.1');
    expect(summary.versionCode).toBe('42');
    expect(summary.minSdk).toBe('24');
    expect(summary.targetSdk).toBe('34');
    expect(summary.permissions).toEqual(['android.permission.INTERNET']);
    expect(summary.launchableActivity).toBe('com.sabhyam.demo.MainActivity');
  });

  it('inspects an APK zip archive including ABIs, dex files, and PNG icon', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'droiddeck-test-'));
    const apkPath = path.join(tmpDir, 'sample.apk');

    const zip = new AdmZip();
    zip.addFile('AndroidManifest.xml', buildMockAxmlBuffer());
    zip.addFile('classes.dex', Buffer.from('dex\n039\0'));
    zip.addFile('lib/arm64-v8a/libnative.so', Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
    zip.addFile('lib/x86_64/libnative.so', Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
    zip.addFile('res/mipmap-xxxhdpi-v4/ic_launcher.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    zip.writeZip(apkPath);

    try {
      const meta = inspectApkFile(apkPath);
      expect(meta.packageName).toBe('com.sabhyam.demo');
      expect(meta.abis).toEqual(['arm64-v8a', 'x86_64']);
      expect(meta.dexFiles).toEqual(['classes.dex']);
      expect(meta.iconDataUrl).toMatch(/^data:image\/png;base64,/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('builds valid emulator CLI arguments', () => {
    const args = buildEmulatorArgs({
      avdName: 'DroidDeck_Pixel',
      gpuMode: 'auto',
      ramMb: 2048,
      cores: 2,
      headless: true,
      coldBoot: true,
      wipeData: false,
      noAudio: true,
    });
    expect(args).toContain('-avd');
    expect(args).toContain('DroidDeck_Pixel');
    expect(args).toContain('-no-window');
    expect(args).toContain('-no-snapshot-load');
    expect(args).toContain('-no-audio');
  });
});
