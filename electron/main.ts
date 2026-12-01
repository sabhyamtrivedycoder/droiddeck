import { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import {
  captureDeviceScreenshotPng,
  connectAdbTarget,
  forceStopPackage,
  getDeviceDisplayInfo,
  installApkOnDevice,
  launchPackageOnDevice,
  listInstalledPackages,
  resolveAdbPath,
  resolveSdkRoot,
  runDeviceShell,
  sendDeviceKeyEvent,
  sendDeviceSwipe,
  sendDeviceTap,
  sendDeviceText,
  setDeviceOrientation,
  spawnLogcatStream,
  uninstallPackageFromDevice,
} from './adbClient';
import { importApkToLibrary, loadApkLibrary, removeApkFromLibrary } from './apkLibrary';
import {
  createAvdProfile,
  inspectRuntimeEnvironment,
  provisionAndroidRuntime,
  resolveJavaHome,
  resolveSdkToolPaths,
  spawnEmulatorProcess,
} from './runtimeManager';
import { EmulatorLaunchOptions } from './types';

let mainWindow: BrowserWindow | null = null;
let emulatorProcess: ChildProcess | null = null;
let logcatProcess: ChildProcess | null = null;

function requireAdb(): string {
  const adb = resolveAdbPath(resolveSdkRoot());
  if (!adb) {
    throw new Error('ADB executable not found. Run Runtime Setup first.');
  }
  return adb;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1080,
    minHeight: 720,
    backgroundColor: '#0b0e14',
    title: 'DroidDeck - PC Android Emulator',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (!app.isPackaged && process.env.ELECTRON_DEV === '1') {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    const distHtml = path.join(__dirname, '..', 'dist', 'index.html');
    if (fs.existsSync(distHtml)) {
      mainWindow.loadFile(distHtml);
    } else {
      mainWindow.loadURL('http://localhost:5173');
    }
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('runtime:getEnvironment', () => inspectRuntimeEnvironment());

  ipcMain.handle('runtime:provision', async (_, systemImage: string, avdName: string) => {
    return provisionAndroidRuntime(systemImage, avdName, (progress) => {
      mainWindow?.webContents.send('provision:progress', progress);
    });
  });

  ipcMain.handle(
    'runtime:createAvd',
    async (_, avdName: string, systemImage: string, deviceType: string) => {
      const sdkRoot = resolveSdkRoot();
      const tools = resolveSdkToolPaths(sdkRoot);
      if (!tools.avdManagerPath) {
        throw new Error('avdmanager.bat not found. Run Runtime Setup first.');
      }
      await createAvdProfile(
        sdkRoot,
        resolveJavaHome(),
        tools.avdManagerPath,
        avdName,
        systemImage,
        deviceType,
      );
      return inspectRuntimeEnvironment();
    },
  );

  ipcMain.handle('emulator:launch', async (_, options: EmulatorLaunchOptions) => {
    if (emulatorProcess && !emulatorProcess.killed) {
      emulatorProcess.kill();
      emulatorProcess = null;
    }
    const sdkRoot = resolveSdkRoot();
    const tools = resolveSdkToolPaths(sdkRoot);
    if (!tools.emulatorPath) {
      throw new Error('Android Emulator binary not found. Run Runtime Setup first.');
    }

    emulatorProcess = spawnEmulatorProcess(
      tools.emulatorPath,
      sdkRoot,
      options,
      (line) => mainWindow?.webContents.send('emulator:log', line),
      (code) => {
        emulatorProcess = null;
        mainWindow?.webContents.send('emulator:exit', code);
      },
    );
    return { ok: true, pid: emulatorProcess.pid };
  });

  ipcMain.handle('emulator:stop', async () => {
    const adb = resolveAdbPath(resolveSdkRoot());
    if (adb) {
      try {
        await runDeviceShell(adb, 'emulator-5554', 'reboot -p');
      } catch {
        // ignore if already down
      }
    }
    if (emulatorProcess && !emulatorProcess.killed) {
      emulatorProcess.kill();
      emulatorProcess = null;
    }
  });

  ipcMain.handle('adb:connect', (_, hostPort: string) => connectAdbTarget(requireAdb(), hostPort));

  ipcMain.handle('apk:getLibrary', () => loadApkLibrary());

  ipcMain.handle('apk:pickAndImport', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Android APK File',
      filters: [{ name: 'Android Package (*.apk)', extensions: ['apk'] }],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return importApkToLibrary(result.filePaths[0]);
  });

  ipcMain.handle('apk:importPath', (_, filePath: string) => importApkToLibrary(filePath));
  ipcMain.handle('apk:remove', (_, id: string) => removeApkFromLibrary(id));

  ipcMain.handle('adb:installApk', (_, serial: string, apkPath: string) =>
    installApkOnDevice(requireAdb(), serial, apkPath),
  );

  ipcMain.handle(
    'adb:launchApp',
    (_, serial: string, packageName: string, activity?: string | null) =>
      launchPackageOnDevice(requireAdb(), serial, packageName, activity),
  );

  ipcMain.handle('adb:forceStop', (_, serial: string, packageName: string) =>
    forceStopPackage(requireAdb(), serial, packageName),
  );

  ipcMain.handle('adb:uninstall', (_, serial: string, packageName: string) =>
    uninstallPackageFromDevice(requireAdb(), serial, packageName),
  );

  ipcMain.handle('adb:listPackages', (_, serial: string, includeSystem: boolean) =>
    listInstalledPackages(requireAdb(), serial, includeSystem),
  );

  ipcMain.handle('adb:displayInfo', (_, serial: string) =>
    getDeviceDisplayInfo(requireAdb(), serial),
  );

  ipcMain.handle('adb:captureFrame', async (_, serial: string) => {
    const pngBuffer = await captureDeviceScreenshotPng(requireAdb(), serial);
    return `data:image/png;base64,${pngBuffer.toString('base64')}`;
  });

  ipcMain.handle('adb:saveScreenshot', async (_, serial: string) => {
    if (!mainWindow) return null;
    const pngBuffer = await captureDeviceScreenshotPng(requireAdb(), serial);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Android Screenshot',
      defaultPath: `droiddeck-screenshot-${Date.now()}.png`,
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, pngBuffer);
    return res.filePath;
  });

  ipcMain.handle('adb:tap', (_, serial: string, x: number, y: number) =>
    sendDeviceTap(requireAdb(), serial, x, y),
  );

  ipcMain.handle(
    'adb:swipe',
    (_, serial: string, x1: number, y1: number, x2: number, y2: number, durationMs?: number) =>
      sendDeviceSwipe(requireAdb(), serial, x1, y1, x2, y2, durationMs),
  );

  ipcMain.handle('adb:keyEvent', (_, serial: string, keyCode: number | string) =>
    sendDeviceKeyEvent(requireAdb(), serial, keyCode),
  );

  ipcMain.handle('adb:inputText', (_, serial: string, text: string) =>
    sendDeviceText(requireAdb(), serial, text),
  );

  ipcMain.handle('adb:setOrientation', (_, serial: string, landscape: boolean) =>
    setDeviceOrientation(requireAdb(), serial, landscape),
  );

  ipcMain.handle('adb:runShell', (_, serial: string, command: string) =>
    runDeviceShell(requireAdb(), serial, command),
  );

  ipcMain.handle('adb:startLogcat', (_, serial: string) => {
    if (logcatProcess && !logcatProcess.killed) {
      logcatProcess.kill();
      logcatProcess = null;
    }
    logcatProcess = spawnLogcatStream(
      requireAdb(),
      serial,
      (lines) => mainWindow?.webContents.send('logcat:lines', lines),
      () => {
        logcatProcess = null;
      },
    );
  });

  ipcMain.handle('adb:stopLogcat', () => {
    if (logcatProcess && !logcatProcess.killed) {
      logcatProcess.kill();
      logcatProcess = null;
    }
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (logcatProcess && !logcatProcess.killed) {
    logcatProcess.kill();
  }
  if (emulatorProcess && !emulatorProcess.killed) {
    emulatorProcess.kill();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
