export interface ApkMetadata {
  id: string;
  fileName: string;
  filePath: string;
  fileSizeBytes: number;
  sha256: string;
  packageName: string;
  appName: string;
  versionName: string;
  versionCode: string;
  minSdk: string;
  targetSdk: string;
  launchableActivity: string | null;
  activities: string[];
  permissions: string[];
  abis: string[];
  dexFiles: string[];
  iconDataUrl: string | null;
  addedAt: string;
}

export interface AdbDevice {
  serial: string;
  state: 'device' | 'offline' | 'unauthorized' | 'bootloader' | string;
  model?: string;
  product?: string;
  transportId?: string;
  isEmulator: boolean;
}

export interface AvdProfile {
  name: string;
  path?: string;
  target?: string;
  abi?: string;
  ramMb?: number;
  cores?: number;
}

export interface RuntimeEnvironment {
  sdkRoot: string;
  adbPath: string | null;
  emulatorPath: string | null;
  sdkManagerPath: string | null;
  avdManagerPath: string | null;
  javaPath: string | null;
  scrcpyPath: string | null;
  hasHypervisor: boolean;
  hostRamGb: number;
  avds: AvdProfile[];
  devices: AdbDevice[];
  recommendedSystemImage: string;
}

export interface InstalledAppInfo {
  packageName: string;
  apkPath?: string;
  isSystem: boolean;
}

export interface ProvisionProgress {
  stage: 'idle' | 'java' | 'cmdline-tools' | 'sdk-packages' | 'avd' | 'ready' | 'error';
  percent: number;
  message: string;
  detail?: string;
}

export interface EmulatorLaunchOptions {
  avdName: string;
  gpuMode: 'auto' | 'swiftshader_indirect' | 'angle_indirect' | 'host';
  ramMb: number;
  cores: number;
  headless: boolean;
  coldBoot: boolean;
  wipeData: boolean;
  noAudio: boolean;
}

export interface DeviceDisplayInfo {
  width: number;
  height: number;
  density: number;
}
