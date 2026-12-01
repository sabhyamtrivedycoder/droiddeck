import { ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { AdbDevice, DeviceDisplayInfo, InstalledAppInfo } from './types';

const execFileAsync = promisify(execFile);

export function resolveSdkRoot(): string {
  const envRoot = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME;
  if (envRoot && fs.existsSync(envRoot)) {
    return envRoot;
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const defaultWinSdk = path.join(localAppData, 'Android', 'Sdk');
  if (fs.existsSync(defaultWinSdk)) {
    return defaultWinSdk;
  }
  return defaultWinSdk;
}

export function findExecutable(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveAdbPath(sdkRoot = resolveSdkRoot()): string | null {
  return findExecutable([
    path.join(sdkRoot, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb'),
    path.join(os.homedir(), '.droiddeck', 'sdk', 'platform-tools', 'adb.exe'),
  ]);
}

function runAdb(
  adbPath: string,
  args: string[],
  timeoutMs = 30000,
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(adbPath, args, {
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
}

export async function listAdbDevices(adbPath: string | null): Promise<AdbDevice[]> {
  if (!adbPath) return [];
  try {
    const { stdout } = await runAdb(adbPath, ['devices', '-l'], 8000);
    const lines = stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('List of devices'));

    const devices: AdbDevice[] = [];
    for (const line of lines) {
      const parts = line.split(/\s+/);
      if (parts.length < 2) continue;
      const serial = parts[0];
      const state = parts[1];
      let model: string | undefined;
      let product: string | undefined;
      let transportId: string | undefined;

      for (const token of parts.slice(2)) {
        if (token.startsWith('model:')) model = token.slice(6).replace(/_/g, ' ');
        else if (token.startsWith('product:')) product = token.slice(8);
        else if (token.startsWith('transport_id:')) transportId = token.slice(13);
      }

      devices.push({
        serial,
        state,
        model,
        product,
        transportId,
        isEmulator: serial.startsWith('emulator-'),
      });
    }
    return devices;
  } catch {
    return [];
  }
}

export async function connectAdbTarget(adbPath: string, hostPort: string): Promise<string> {
  const { stdout, stderr } = await runAdb(adbPath, ['connect', hostPort], 10000);
  return `${stdout} ${stderr}`.trim();
}

export async function installApkOnDevice(
  adbPath: string,
  serial: string,
  apkPath: string,
): Promise<string> {
  const { stdout, stderr } = await runAdb(
    adbPath,
    ['-s', serial, 'install', '-r', '-d', apkPath],
    120000,
  );
  const combined = `${stdout}\n${stderr}`.trim();
  if (!combined.toLowerCase().includes('success')) {
    throw new Error(combined || 'APK installation failed');
  }
  return combined;
}

export async function launchPackageOnDevice(
  adbPath: string,
  serial: string,
  packageName: string,
  launchableActivity?: string | null,
): Promise<string> {
  if (launchableActivity) {
    const component = launchableActivity.includes('/')
      ? launchableActivity
      : `${packageName}/${launchableActivity}`;
    const { stdout, stderr } = await runAdb(
      adbPath,
      ['-s', serial, 'shell', 'am', 'start', '-n', component],
      15000,
    );
    const out = `${stdout}\n${stderr}`.trim();
    if (!out.toLowerCase().includes('error')) {
      return out;
    }
  }

  const { stdout, stderr } = await runAdb(
    adbPath,
    [
      '-s',
      serial,
      'shell',
      'monkey',
      '-p',
      packageName,
      '-c',
      'android.intent.category.LAUNCHER',
      '1',
    ],
    15000,
  );
  return `${stdout}\n${stderr}`.trim();
}

export async function forceStopPackage(
  adbPath: string,
  serial: string,
  packageName: string,
): Promise<void> {
  await runAdb(adbPath, ['-s', serial, 'shell', 'am', 'force-stop', packageName], 10000);
}

export async function uninstallPackageFromDevice(
  adbPath: string,
  serial: string,
  packageName: string,
): Promise<string> {
  const { stdout, stderr } = await runAdb(adbPath, ['-s', serial, 'uninstall', packageName], 30000);
  return `${stdout}\n${stderr}`.trim();
}

export async function listInstalledPackages(
  adbPath: string,
  serial: string,
  includeSystem = false,
): Promise<InstalledAppInfo[]> {
  const args = ['-s', serial, 'shell', 'pm', 'list', 'packages'];
  if (!includeSystem) {
    args.push('-3');
  }
  const { stdout } = await runAdb(adbPath, args, 15000);
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('package:'))
    .map((line) => ({
      packageName: line.slice('package:'.length).trim(),
      isSystem: includeSystem,
    }))
    .sort((a, b) => a.packageName.localeCompare(b.packageName));
}

export async function getDeviceDisplayInfo(
  adbPath: string,
  serial: string,
): Promise<DeviceDisplayInfo> {
  let width = 1080;
  let height = 2400;
  let density = 420;

  try {
    const { stdout: sizeOut } = await runAdb(adbPath, ['-s', serial, 'shell', 'wm', 'size'], 6000);
    const overrideMatch = sizeOut.match(/Override size:\s*(\d+)x(\d+)/i);
    const physicalMatch = sizeOut.match(/Physical size:\s*(\d+)x(\d+)/i);
    const m = overrideMatch || physicalMatch;
    if (m) {
      width = parseInt(m[1], 10);
      height = parseInt(m[2], 10);
    }
  } catch {
    // keep default
  }

  try {
    const { stdout: densOut } = await runAdb(
      adbPath,
      ['-s', serial, 'shell', 'wm', 'density'],
      6000,
    );
    const m = densOut.match(/(?:Override|Physical) density:\s*(\d+)/i);
    if (m) {
      density = parseInt(m[1], 10);
    }
  } catch {
    // keep default
  }

  return { width, height, density };
}

export function captureDeviceScreenshotPng(adbPath: string, serial: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p'], {
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];

    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error('Screencap timed out'));
    }, 8000);

    proc.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    proc.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      const buf = Buffer.concat(chunks);
      if (code === 0 && buf.length > 8) {
        resolve(buf);
      } else {
        reject(new Error(Buffer.concat(errChunks).toString('utf8') || `Screencap exited ${code}`));
      }
    });
  });
}

export async function sendDeviceTap(
  adbPath: string,
  serial: string,
  x: number,
  y: number,
): Promise<void> {
  await runAdb(
    adbPath,
    ['-s', serial, 'shell', 'input', 'tap', String(Math.round(x)), String(Math.round(y))],
    5000,
  );
}

export async function sendDeviceSwipe(
  adbPath: string,
  serial: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  durationMs = 250,
): Promise<void> {
  await runAdb(
    adbPath,
    [
      '-s',
      serial,
      'shell',
      'input',
      'swipe',
      String(Math.round(x1)),
      String(Math.round(y1)),
      String(Math.round(x2)),
      String(Math.round(y2)),
      String(Math.max(50, Math.round(durationMs))),
    ],
    6000,
  );
}

export async function sendDeviceKeyEvent(
  adbPath: string,
  serial: string,
  keyCode: number | string,
): Promise<void> {
  await runAdb(adbPath, ['-s', serial, 'shell', 'input', 'keyevent', String(keyCode)], 5000);
}

export async function sendDeviceText(
  adbPath: string,
  serial: string,
  text: string,
): Promise<void> {
  // Android `input text` interprets spaces as %s and rejects unescaped shell metacharacters.
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/ /g, '%s')
    .replace(/(["'`$&|;<>()!\\*?\[\]{}])/g, '\\$1');
  await runAdb(adbPath, ['-s', serial, 'shell', 'input', 'text', escaped], 5000);
}

export async function setDeviceOrientation(
  adbPath: string,
  serial: string,
  landscape: boolean,
): Promise<void> {
  await runAdb(
    adbPath,
    ['-s', serial, 'shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'],
    5000,
  );
  await runAdb(
    adbPath,
    ['-s', serial, 'shell', 'settings', 'put', 'system', 'user_rotation', landscape ? '1' : '0'],
    5000,
  );
}

export async function runDeviceShell(
  adbPath: string,
  serial: string,
  command: string,
): Promise<string> {
  const { stdout, stderr } = await runAdb(adbPath, ['-s', serial, 'shell', command], 20000);
  return `${stdout}${stderr ? `\n${stderr}` : ''}`.trim();
}

export function spawnLogcatStream(
  adbPath: string,
  serial: string,
  onLines: (lines: string[]) => void,
  onExit: (code: number | null) => void,
): ChildProcess {
  const proc = spawn(adbPath, ['-s', serial, 'logcat', '-T', '120', '-v', 'time'], {
    windowsHide: true,
  });

  let remainder = '';
  proc.stdout.on('data', (chunk: Buffer) => {
    const text = remainder + chunk.toString('utf8');
    const split = text.split(/\r?\n/);
    remainder = split.pop() || '';
    if (split.length > 0) {
      onLines(split);
    }
  });

  proc.stderr.on('data', (chunk: Buffer) => {
    const msg = chunk.toString('utf8').trim();
    if (msg) onLines([`[adb stderr] ${msg}`]);
  });

  proc.on('close', (code) => {
    onExit(code);
  });

  return proc;
}
