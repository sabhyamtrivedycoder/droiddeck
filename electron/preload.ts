import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  ApkMetadata,
  DeviceDisplayInfo,
  EmulatorLaunchOptions,
  InstalledAppInfo,
  ProvisionProgress,
  RuntimeEnvironment,
} from './types';

export interface DroidDeckApi {
  getPathForFile: (file: File) => string;
  getEnvironment: () => Promise<RuntimeEnvironment>;
  provisionRuntime: (systemImage: string, avdName: string) => Promise<RuntimeEnvironment>;
  createAvd: (avdName: string, systemImage: string, deviceType: string) => Promise<RuntimeEnvironment>;
  launchEmulator: (options: EmulatorLaunchOptions) => Promise<{ ok: boolean; pid?: number }>;
  stopEmulator: () => Promise<void>;
  connectAdb: (hostPort: string) => Promise<string>;
  getLibrary: () => Promise<ApkMetadata[]>;
  pickAndImportApk: () => Promise<ApkMetadata | null>;
  importApkPath: (filePath: string) => Promise<ApkMetadata>;
  removeApk: (id: string) => Promise<ApkMetadata[]>;
  installApk: (serial: string, apkPath: string) => Promise<string>;
  launchApp: (serial: string, packageName: string, activity?: string | null) => Promise<string>;
  forceStopApp: (serial: string, packageName: string) => Promise<void>;
  uninstallApp: (serial: string, packageName: string) => Promise<string>;
  listPackages: (serial: string, includeSystem: boolean) => Promise<InstalledAppInfo[]>;
  getDisplayInfo: (serial: string) => Promise<DeviceDisplayInfo>;
  captureFrame: (serial: string) => Promise<string>;
  saveScreenshot: (serial: string) => Promise<string | null>;
  tap: (serial: string, x: number, y: number) => Promise<void>;
  swipe: (
    serial: string,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    durationMs?: number,
  ) => Promise<void>;
  keyEvent: (serial: string, keyCode: number | string) => Promise<void>;
  inputText: (serial: string, text: string) => Promise<void>;
  setOrientation: (serial: string, landscape: boolean) => Promise<void>;
  runShell: (serial: string, command: string) => Promise<string>;
  startLogcat: (serial: string) => Promise<void>;
  stopLogcat: () => Promise<void>;
  onProvisionProgress: (cb: (progress: ProvisionProgress) => void) => () => void;
  onEmulatorLog: (cb: (line: string) => void) => () => void;
  onEmulatorExit: (cb: (code: number | null) => void) => () => void;
  onLogcatLines: (cb: (lines: string[]) => void) => () => void;
}

const api: DroidDeckApi = {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  getEnvironment: () => ipcRenderer.invoke('runtime:getEnvironment'),
  provisionRuntime: (systemImage, avdName) =>
    ipcRenderer.invoke('runtime:provision', systemImage, avdName),
  createAvd: (avdName, systemImage, deviceType) =>
    ipcRenderer.invoke('runtime:createAvd', avdName, systemImage, deviceType),
  launchEmulator: (options) => ipcRenderer.invoke('emulator:launch', options),
  stopEmulator: () => ipcRenderer.invoke('emulator:stop'),
  connectAdb: (hostPort) => ipcRenderer.invoke('adb:connect', hostPort),
  getLibrary: () => ipcRenderer.invoke('apk:getLibrary'),
  pickAndImportApk: () => ipcRenderer.invoke('apk:pickAndImport'),
  importApkPath: (filePath) => ipcRenderer.invoke('apk:importPath', filePath),
  removeApk: (id) => ipcRenderer.invoke('apk:remove', id),
  installApk: (serial, apkPath) => ipcRenderer.invoke('adb:installApk', serial, apkPath),
  launchApp: (serial, packageName, activity) =>
    ipcRenderer.invoke('adb:launchApp', serial, packageName, activity),
  forceStopApp: (serial, packageName) =>
    ipcRenderer.invoke('adb:forceStop', serial, packageName),
  uninstallApp: (serial, packageName) =>
    ipcRenderer.invoke('adb:uninstall', serial, packageName),
  listPackages: (serial, includeSystem) =>
    ipcRenderer.invoke('adb:listPackages', serial, includeSystem),
  getDisplayInfo: (serial) => ipcRenderer.invoke('adb:displayInfo', serial),
  captureFrame: (serial) => ipcRenderer.invoke('adb:captureFrame', serial),
  saveScreenshot: (serial) => ipcRenderer.invoke('adb:saveScreenshot', serial),
  tap: (serial, x, y) => ipcRenderer.invoke('adb:tap', serial, x, y),
  swipe: (serial, x1, y1, x2, y2, durationMs) =>
    ipcRenderer.invoke('adb:swipe', serial, x1, y1, x2, y2, durationMs),
  keyEvent: (serial, keyCode) => ipcRenderer.invoke('adb:keyEvent', serial, keyCode),
  inputText: (serial, text) => ipcRenderer.invoke('adb:inputText', serial, text),
  setOrientation: (serial, landscape) =>
    ipcRenderer.invoke('adb:setOrientation', serial, landscape),
  runShell: (serial, command) => ipcRenderer.invoke('adb:runShell', serial, command),
  startLogcat: (serial) => ipcRenderer.invoke('adb:startLogcat', serial),
  stopLogcat: () => ipcRenderer.invoke('adb:stopLogcat'),
  onProvisionProgress: (cb) => {
    const handler = (_: Electron.IpcRendererEvent, data: ProvisionProgress) => cb(data);
    ipcRenderer.on('provision:progress', handler);
    return () => ipcRenderer.removeListener('provision:progress', handler);
  },
  onEmulatorLog: (cb) => {
    const handler = (_: Electron.IpcRendererEvent, line: string) => cb(line);
    ipcRenderer.on('emulator:log', handler);
    return () => ipcRenderer.removeListener('emulator:log', handler);
  },
  onEmulatorExit: (cb) => {
    const handler = (_: Electron.IpcRendererEvent, code: number | null) => cb(code);
    ipcRenderer.on('emulator:exit', handler);
    return () => ipcRenderer.removeListener('emulator:exit', handler);
  },
  onLogcatLines: (cb) => {
    const handler = (_: Electron.IpcRendererEvent, lines: string[]) => cb(lines);
    ipcRenderer.on('logcat:lines', handler);
    return () => ipcRenderer.removeListener('logcat:lines', handler);
  },
};

contextBridge.exposeInMainWorld('droiddeck', api);
