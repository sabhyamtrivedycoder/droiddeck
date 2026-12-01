import { ChildProcess, execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  findExecutable,
  listAdbDevices,
  resolveAdbPath,
  resolveSdkRoot,
} from './adbClient';
import {
  AvdProfile,
  EmulatorLaunchOptions,
  ProvisionProgress,
  RuntimeEnvironment,
} from './types';

const execFileAsync = promisify(execFile);

const DROIDDECK_HOME = path.join(os.homedir(), '.droiddeck');
const DEFAULT_SYSTEM_IMAGE = 'system-images;android-34;google_apis;x86_64';
const FALLBACK_CMDLINE_TOOLS_URL =
  'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip';
const ADOPTIUM_JDK17_URL =
  'https://api.adoptium.net/v3/binary/latest/17/ga/windows/x64/jdk/hotspot/normal/eclipse?project=jdk';

export function getDroidDeckHome(): string {
  fs.mkdirSync(DROIDDECK_HOME, { recursive: true });
  return DROIDDECK_HOME;
}

export function resolveJavaHome(): string | null {
  const candidates: string[] = [];
  if (process.env.JAVA_HOME) candidates.push(process.env.JAVA_HOME);

  const localJdkRoot = path.join(DROIDDECK_HOME, 'jdk');
  if (fs.existsSync(localJdkRoot)) {
    for (const entry of fs.readdirSync(localJdkRoot)) {
      candidates.push(path.join(localJdkRoot, entry));
    }
    candidates.push(localJdkRoot);
  }

  for (const base of [
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Android\\Android Studio\\jbr',
  ]) {
    if (base.endsWith('jbr')) {
      candidates.push(base);
    } else if (fs.existsSync(base)) {
      for (const entry of fs.readdirSync(base)) {
        candidates.push(path.join(base, entry));
      }
    }
  }

  for (const home of candidates) {
    const javaExe = path.join(home, 'bin', 'java.exe');
    if (fs.existsSync(javaExe)) {
      return home;
    }
  }
  return null;
}

export function resolveSdkToolPaths(sdkRoot: string): {
  emulatorPath: string | null;
  sdkManagerPath: string | null;
  avdManagerPath: string | null;
  scrcpyPath: string | null;
} {
  const emulatorPath = findExecutable([path.join(sdkRoot, 'emulator', 'emulator.exe')]);

  const cmdlineCandidates = [
    path.join(sdkRoot, 'cmdline-tools', 'latest', 'bin'),
    path.join(sdkRoot, 'cmdline-tools', 'bin'),
  ];
  const cmdlineDir = path.join(sdkRoot, 'cmdline-tools');
  if (fs.existsSync(cmdlineDir)) {
    for (const sub of fs.readdirSync(cmdlineDir)) {
      cmdlineCandidates.push(path.join(cmdlineDir, sub, 'bin'));
    }
  }

  const sdkManagerPath = findExecutable(
    cmdlineCandidates.map((dir) => path.join(dir, 'sdkmanager.bat')),
  );
  const avdManagerPath = findExecutable(
    cmdlineCandidates.map((dir) => path.join(dir, 'avdmanager.bat')),
  );

  const scrcpyCandidates: string[] = [];
  const scrcpyDir = path.join(DROIDDECK_HOME, 'scrcpy');
  if (fs.existsSync(scrcpyDir)) {
    scrcpyCandidates.push(path.join(scrcpyDir, 'scrcpy.exe'));
    for (const sub of fs.readdirSync(scrcpyDir)) {
      scrcpyCandidates.push(path.join(scrcpyDir, sub, 'scrcpy.exe'));
    }
  }
  const scrcpyPath = findExecutable(scrcpyCandidates);

  return { emulatorPath, sdkManagerPath, avdManagerPath, scrcpyPath };
}

export function listAvdProfiles(): AvdProfile[] {
  const avdHome = process.env.ANDROID_AVD_HOME || path.join(os.homedir(), '.android', 'avd');
  if (!fs.existsSync(avdHome)) return [];

  const profiles: AvdProfile[] = [];
  for (const entry of fs.readdirSync(avdHome)) {
    if (!entry.endsWith('.ini')) continue;
    const name = entry.slice(0, -4);
    const iniPath = path.join(avdHome, entry);
    const avdDir = path.join(avdHome, `${name}.avd`);
    const configIni = path.join(avdDir, 'config.ini');

    let target: string | undefined;
    let abi: string | undefined;
    let ramMb: number | undefined;
    let cores: number | undefined;

    try {
      const iniText = fs.readFileSync(iniPath, 'utf8');
      const targetMatch = iniText.match(/^target=(.+)$/m);
      if (targetMatch) target = targetMatch[1].trim();
    } catch {
      // ignore
    }

    try {
      if (fs.existsSync(configIni)) {
        const cfg = fs.readFileSync(configIni, 'utf8');
        const abiMatch = cfg.match(/^abi\.type=(.+)$/m);
        const ramMatch = cfg.match(/^hw\.ramSize=(\d+)/m);
        const cpuMatch = cfg.match(/^hw\.cpu\.ncore=(\d+)/m);
        if (abiMatch) abi = abiMatch[1].trim();
        if (ramMatch) ramMb = parseInt(ramMatch[1], 10);
        if (cpuMatch) cores = parseInt(cpuMatch[1], 10);
      }
    } catch {
      // ignore
    }

    profiles.push({
      name,
      path: avdDir,
      target,
      abi,
      ramMb,
      cores,
    });
  }
  return profiles.sort((a, b) => a.name.localeCompare(b.name));
}

export async function inspectRuntimeEnvironment(): Promise<RuntimeEnvironment> {
  const sdkRoot = resolveSdkRoot();
  const adbPath = resolveAdbPath(sdkRoot);
  const javaHome = resolveJavaHome();
  const tools = resolveSdkToolPaths(sdkRoot);
  const devices = await listAdbDevices(adbPath);
  const avds = listAvdProfiles();
  const hostRamGb = Math.round((os.totalmem() / (1024 * 1024 * 1024)) * 10) / 10;

  return {
    sdkRoot,
    adbPath,
    emulatorPath: tools.emulatorPath,
    sdkManagerPath: tools.sdkManagerPath,
    avdManagerPath: tools.avdManagerPath,
    javaPath: javaHome ? path.join(javaHome, 'bin', 'java.exe') : null,
    scrcpyPath: tools.scrcpyPath,
    hasHypervisor: process.platform === 'win32',
    hostRamGb,
    avds,
    devices,
    recommendedSystemImage: DEFAULT_SYSTEM_IMAGE,
  };
}

function downloadFileWithRedirects(
  url: string,
  destPath: string,
  onProgress: (downloadedBytes: number, totalBytes: number) => void,
  redirects = 0,
): Promise<void> {
  if (redirects > 8) {
    return Promise.reject(new Error('Too many HTTP redirects during download'));
  }

  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: { 'User-Agent': 'DroidDeck-Emulator/1.0' },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          downloadFileWithRedirects(nextUrl, destPath, onProgress, redirects + 1)
            .then(resolve)
            .catch(reject);
          return;
        }

        if (status < 200 || status >= 300) {
          res.resume();
          reject(new Error(`HTTP ${status} downloading ${url}`));
          return;
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let downloadedBytes = 0;
        const out = fs.createWriteStream(destPath);

        res.on('data', (chunk: Buffer) => {
          downloadedBytes += chunk.length;
          onProgress(downloadedBytes, totalBytes);
        });

        res.pipe(out);
        out.on('finish', () => {
          out.close();
          resolve();
        });
        out.on('error', (err) => {
          fs.rmSync(destPath, { force: true });
          reject(err);
        });
      },
    );

    req.on('error', (err) => {
      reject(err);
    });
  });
}

async function extractZipArchive(zipPath: string, destDir: string): Promise<void> {
  fs.mkdirSync(destDir, { recursive: true });
  try {
    await execFileAsync('tar', ['-xf', zipPath, '-C', destDir], {
      windowsHide: true,
      timeout: 300000,
    });
  } catch {
    await execFileAsync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`,
      ],
      { windowsHide: true, timeout: 300000 },
    );
  }
}

function buildSdkEnv(sdkRoot: string, javaHome: string | null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ANDROID_SDK_ROOT: sdkRoot, ANDROID_HOME: sdkRoot };
  if (javaHome) {
    env.JAVA_HOME = javaHome;
    env.PATH = `${path.join(javaHome, 'bin')};${env.PATH || ''}`;
  }
  return env;
}

function quoteBatchArg(arg: string): string {
  if (/[\s;,"^&|<>()]/.test(arg)) {
    return `"${arg.replace(/"/g, '\\"')}"`;
  }
  return arg;
}

function runCommandWithInput(
  cmd: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  stdinText: string | null,
  onOutput: (line: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const isBat = cmd.toLowerCase().endsWith('.bat');
    const spawnCmd = isBat ? 'cmd.exe' : cmd;
    const spawnArgs = isBat
      ? ['/d', '/s', '/c', `"${quoteBatchArg(cmd)} ${args.map(quoteBatchArg).join(' ')}"`]
      : args;

    const proc = spawn(spawnCmd, spawnArgs, {
      env,
      shell: false,
      windowsVerbatimArguments: isBat,
      windowsHide: true,
    });

    if (stdinText && proc.stdin) {
      proc.stdin.write(stdinText);
      proc.stdin.end();
    }

    const handleChunk = (buf: Buffer) => {
      const text = buf.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed) onOutput(trimmed);
      }
    };

    proc.stdout?.on('data', handleChunk);
    proc.stderr?.on('data', handleChunk);
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(cmd)} exited with code ${code}`));
    });
  });
}

export async function provisionAndroidRuntime(
  systemImage: string,
  avdName: string,
  onProgress: (p: ProvisionProgress) => void,
): Promise<RuntimeEnvironment> {
  const sdkRoot = resolveSdkRoot();
  fs.mkdirSync(sdkRoot, { recursive: true });
  const downloadsDir = path.join(DROIDDECK_HOME, 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });

  // 1. Ensure Java 17+
  let javaHome = resolveJavaHome();
  if (!javaHome) {
    const jdkZip = path.join(downloadsDir, 'openjdk-17.zip');
    onProgress({
      stage: 'java',
      percent: 5,
      message: 'Downloading portable OpenJDK 17 runtime...',
      detail: ADOPTIUM_JDK17_URL,
    });
    await downloadFileWithRedirects(ADOPTIUM_JDK17_URL, jdkZip, (done, total) => {
      const pct = total > 0 ? Math.min(18, 5 + Math.round((done / total) * 13)) : 10;
      onProgress({
        stage: 'java',
        percent: pct,
        message: 'Downloading portable OpenJDK 17 runtime...',
        detail: `${(done / 1048576).toFixed(1)} MB${total ? ` / ${(total / 1048576).toFixed(1)} MB` : ''}`,
      });
    });

    onProgress({
      stage: 'java',
      percent: 20,
      message: 'Extracting OpenJDK 17...',
    });
    const jdkTarget = path.join(DROIDDECK_HOME, 'jdk');
    await extractZipArchive(jdkZip, jdkTarget);
    fs.rmSync(jdkZip, { force: true });
    javaHome = resolveJavaHome();
    if (!javaHome) {
      throw new Error('Failed to locate java.exe after extracting OpenJDK 17');
    }
  }

  // 2. Ensure Android cmdline-tools
  let tools = resolveSdkToolPaths(sdkRoot);
  if (!tools.sdkManagerPath || !tools.avdManagerPath) {
    const cmdlineZip = path.join(downloadsDir, 'cmdline-tools.zip');
    onProgress({
      stage: 'cmdline-tools',
      percent: 25,
      message: 'Downloading Android SDK Command-line Tools...',
      detail: FALLBACK_CMDLINE_TOOLS_URL,
    });
    await downloadFileWithRedirects(FALLBACK_CMDLINE_TOOLS_URL, cmdlineZip, (done, total) => {
      const pct = total > 0 ? Math.min(35, 25 + Math.round((done / total) * 10)) : 30;
      onProgress({
        stage: 'cmdline-tools',
        percent: pct,
        message: 'Downloading Android SDK Command-line Tools...',
        detail: `${(done / 1048576).toFixed(1)} MB${total ? ` / ${(total / 1048576).toFixed(1)} MB` : ''}`,
      });
    });

    onProgress({
      stage: 'cmdline-tools',
      percent: 37,
      message: 'Installing Android Command-line Tools...',
    });
    const tempExtract = path.join(downloadsDir, 'cmdline-extract');
    fs.rmSync(tempExtract, { recursive: true, force: true });
    await extractZipArchive(cmdlineZip, tempExtract);
    fs.rmSync(cmdlineZip, { force: true });

    const latestDir = path.join(sdkRoot, 'cmdline-tools', 'latest');
    fs.rmSync(latestDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(latestDir), { recursive: true });
    const extractedRoot = path.join(tempExtract, 'cmdline-tools');
    if (fs.existsSync(extractedRoot)) {
      fs.cpSync(extractedRoot, latestDir, { recursive: true });
    } else {
      fs.cpSync(tempExtract, latestDir, { recursive: true });
    }
    fs.rmSync(tempExtract, { recursive: true, force: true });
    tools = resolveSdkToolPaths(sdkRoot);
  }

  if (!tools.sdkManagerPath || !tools.avdManagerPath) {
    throw new Error('sdkmanager.bat or avdmanager.bat not found after installation');
  }

  const env = buildSdkEnv(sdkRoot, javaHome);

  // 3. Accept licenses & install platform-tools, emulator, platform, system-image
  onProgress({
    stage: 'sdk-packages',
    percent: 42,
    message: 'Accepting Android SDK licenses...',
  });
  const yesAnswers = Array(30).fill('y').join('\n') + '\n';
  await runCommandWithInput(
    tools.sdkManagerPath,
    [`--sdk_root=${sdkRoot}`, '--licenses'],
    env,
    yesAnswers,
    (line) => {
      onProgress({
        stage: 'sdk-packages',
        percent: 44,
        message: 'Accepting Android SDK licenses...',
        detail: line,
      });
    },
  );

  const apiMatch = systemImage.match(/android-(\d+)/);
  const platformPkg = apiMatch ? `platforms;android-${apiMatch[1]}` : 'platforms;android-34';
  const packages = ['platform-tools', 'emulator', platformPkg, systemImage];

  onProgress({
    stage: 'sdk-packages',
    percent: 48,
    message: 'Downloading Android Emulator & System Image (this may take a few minutes)...',
    detail: packages.join(', '),
  });

  await runCommandWithInput(
    tools.sdkManagerPath,
    [`--sdk_root=${sdkRoot}`, ...packages],
    env,
    yesAnswers,
    (line) => {
      const pctMatch = line.match(/(\d+)%/);
      const pct = pctMatch
        ? Math.min(88, 48 + Math.round(parseInt(pctMatch[1], 10) * 0.4))
        : 60;
      onProgress({
        stage: 'sdk-packages',
        percent: pct,
        message: 'Installing Android Emulator & System Image...',
        detail: line,
      });
    },
  );

  // 4. Create default AVD if missing
  onProgress({
    stage: 'avd',
    percent: 90,
    message: `Creating virtual device "${avdName}"...`,
  });

  const existingAvds = listAvdProfiles();
  if (!existingAvds.some((a) => a.name === avdName)) {
    await createAvdProfile(sdkRoot, javaHome, tools.avdManagerPath, avdName, systemImage);
  }

  onProgress({
    stage: 'ready',
    percent: 100,
    message: 'Android emulator runtime is ready.',
  });

  return inspectRuntimeEnvironment();
}

export async function createAvdProfile(
  sdkRoot: string,
  javaHome: string | null,
  avdManagerPath: string,
  avdName: string,
  systemImage: string,
  deviceType = 'pixel_6',
): Promise<void> {
  const env = buildSdkEnv(sdkRoot, javaHome);
  await runCommandWithInput(
    avdManagerPath,
    ['create', 'avd', '--force', '-n', avdName, '-k', systemImage, '-d', deviceType],
    env,
    'no\n',
    () => {},
  );

  // Tune AVD config.ini for smooth Windows performance on 6-8 GB hosts
  const avdHome = process.env.ANDROID_AVD_HOME || path.join(os.homedir(), '.android', 'avd');
  const configPath = path.join(avdHome, `${avdName}.avd`, 'config.ini');
  if (fs.existsSync(configPath)) {
    let cfg = fs.readFileSync(configPath, 'utf8');
    const hostGb = os.totalmem() / (1024 * 1024 * 1024);
    const recommendedRam = hostGb >= 12 ? 4096 : 2048;

    const overrides: Record<string, string> = {
      'hw.ramSize': String(recommendedRam),
      'hw.cpu.ncore': '2',
      'hw.keyboard': 'yes',
      'hw.gpu.enabled': 'yes',
      'hw.gpu.mode': 'auto',
      'disk.dataPartition.size': '6144M',
      'vm.heapSize': '256',
    };

    for (const [key, val] of Object.entries(overrides)) {
      const re = new RegExp(`^${key.replace('.', '\\.')}=.*$`, 'm');
      if (re.test(cfg)) {
        cfg = cfg.replace(re, `${key}=${val}`);
      } else {
        cfg += `\n${key}=${val}`;
      }
    }
    fs.writeFileSync(configPath, cfg, 'utf8');
  }
}

export function buildEmulatorArgs(options: EmulatorLaunchOptions): string[] {
  const args = [
    '-avd',
    options.avdName,
    '-memory',
    String(options.ramMb),
    '-cores',
    String(options.cores),
    '-gpu',
    options.gpuMode,
    '-netdelay',
    'none',
    '-netspeed',
    'full',
    '-no-boot-anim',
  ];

  if (options.headless) {
    args.push('-no-window');
  }
  if (options.coldBoot) {
    args.push('-no-snapshot-load');
  }
  if (options.wipeData) {
    args.push('-wipe-data');
  }
  if (options.noAudio) {
    args.push('-no-audio');
  }
  return args;
}

export function spawnEmulatorProcess(
  emulatorPath: string,
  sdkRoot: string,
  options: EmulatorLaunchOptions,
  onLog: (line: string) => void,
  onExit: (code: number | null) => void,
): ChildProcess {
  const args = buildEmulatorArgs(options);
  const env = buildSdkEnv(sdkRoot, resolveJavaHome());
  const proc = spawn(emulatorPath, args, {
    env,
    windowsHide: options.headless,
  });

  const emit = (buf: Buffer) => {
    for (const line of buf.toString('utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) onLog(trimmed);
    }
  };

  proc.stdout?.on('data', emit);
  proc.stderr?.on('data', emit);
  proc.on('close', onExit);
  return proc;
}
