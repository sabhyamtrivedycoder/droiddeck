import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Cpu,
  FolderOpen,
  Layers,
  Package,
  Play,
  Settings,
  Smartphone,
  Square,
  Terminal,
  UploadCloud,
} from 'lucide-react';
import { ApkLibraryView } from './components/ApkLibraryView';
import { ConsoleView } from './components/ConsoleView';
import { DeviceAppsView } from './components/DeviceAppsView';
import { DeviceViewport } from './components/DeviceViewport';
import { RuntimeSetupView } from './components/RuntimeSetupView';
import { isBrowserHostedMode } from './webFallback';
import type {
  ApkMetadata,
  EmulatorLaunchOptions,
  ProvisionProgress,
  RuntimeEnvironment,
} from './types';

type TabId = 'emulator' | 'library' | 'apps' | 'console' | 'setup';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabId>('emulator');
  const [env, setEnv] = useState<RuntimeEnvironment | null>(null);
  const [library, setLibrary] = useState<ApkMetadata[]>([]);
  const [selectedSerial, setSelectedSerial] = useState<string>('');
  const [streaming, setStreaming] = useState(true);
  const [landscape, setLandscape] = useState(false);
  const [emulatorRunning, setEmulatorRunning] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const [provisionProgress, setProvisionProgress] = useState<ProvisionProgress | null>(null);
  const [emulatorLogs, setEmulatorLogs] = useState<string[]>([]);
  const [logcatLines, setLogcatLines] = useState<string[]>([]);
  const [logcatActive, setLogcatActive] = useState(false);
  const [busyApkId, setBusyApkId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [launchOptions, setLaunchOptions] = useState<EmulatorLaunchOptions>({
    avdName: 'DroidDeck_Pixel',
    gpuMode: 'auto',
    ramMb: 2048,
    cores: 2,
    headless: false,
    coldBoot: false,
    wipeData: false,
    noAudio: false,
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshEnvironment = useCallback(async () => {
    try {
      const next = await window.droiddeck.getEnvironment();
      setEnv(next);
      if (next.avds.length > 0) {
        setLaunchOptions((prev) =>
          next.avds.some((a) => a.name === prev.avdName)
            ? prev
            : { ...prev, avdName: next.avds[0].name },
        );
      }
      if (next.devices.length > 0) {
        setSelectedSerial((prev) =>
          next.devices.some((d) => d.serial === prev) ? prev : next.devices[0].serial,
        );
      } else {
        setSelectedSerial('');
      }
    } catch (err) {
      showToast(`Environment check failed: ${(err as Error).message}`);
    }
  }, [showToast]);

  const refreshLibrary = useCallback(async () => {
    const items = await window.droiddeck.getLibrary();
    setLibrary(items);
  }, []);

  useEffect(() => {
    refreshEnvironment();
    refreshLibrary();

    const timer = setInterval(() => {
      refreshEnvironment();
    }, 4000);

    const offProv = window.droiddeck.onProvisionProgress((p) => {
      setProvisionProgress(p);
    });
    const offEmuLog = window.droiddeck.onEmulatorLog((line) => {
      setEmulatorLogs((prev) => [...prev.slice(-300), line]);
    });
    const offEmuExit = window.droiddeck.onEmulatorExit((code) => {
      setEmulatorRunning(false);
      showToast(`Emulator exited (code ${code ?? 0})`);
      refreshEnvironment();
    });
    const offLogcat = window.droiddeck.onLogcatLines((lines) => {
      setLogcatLines((prev) => [...prev.slice(-600), ...lines]);
    });

    return () => {
      clearInterval(timer);
      offProv();
      offEmuLog();
      offEmuExit();
      offLogcat();
    };
  }, [refreshEnvironment, refreshLibrary, showToast]);

  const activeDevice = useMemo(
    () => env?.devices.find((d) => d.serial === selectedSerial) || env?.devices[0] || null,
    [env, selectedSerial],
  );

  const isDeviceOnline = activeDevice?.state === 'device';

  const handleBootEmulator = async () => {
    if (!env?.emulatorPath || env.avds.length === 0) {
      setActiveTab('setup');
      showToast('Install the Android runtime & AVD first.');
      return;
    }
    try {
      setEmulatorLogs([]);
      setEmulatorRunning(true);
      await window.droiddeck.launchEmulator(launchOptions);
      showToast(`Booting ${launchOptions.avdName}...`);
    } catch (err) {
      setEmulatorRunning(false);
      showToast(`Boot failed: ${(err as Error).message}`);
    }
  };

  const handleStopEmulator = async () => {
    await window.droiddeck.stopEmulator();
    setEmulatorRunning(false);
    showToast('Emulator stopped.');
    refreshEnvironment();
  };

  const handleInstallAndLaunch = async (apk: ApkMetadata, launchAfter: boolean) => {
    if (!activeDevice || activeDevice.state !== 'device') {
      showToast('No online Android device. Boot the emulator first.');
      return;
    }
    setBusyApkId(apk.id);
    try {
      showToast(`Installing ${apk.appName}...`);
      await window.droiddeck.installApk(activeDevice.serial, apk.filePath);
      if (launchAfter) {
        await window.droiddeck.launchApp(
          activeDevice.serial,
          apk.packageName,
          apk.launchableActivity,
        );
        showToast(`Running ${apk.appName} (${apk.packageName})`);
        setActiveTab('emulator');
      } else {
        showToast(`Installed ${apk.appName}`);
      }
    } catch (err) {
      showToast(`APK failed: ${(err as Error).message}`);
    } finally {
      setBusyApkId(null);
    }
  };

  const handlePickApk = async () => {
    try {
      const imported = await window.droiddeck.pickAndImportApk();
      if (!imported) return;
      await refreshLibrary();
      showToast(`Imported ${imported.appName} (${imported.packageName})`);
      if (isDeviceOnline) {
        await handleInstallAndLaunch(imported, true);
      } else if (isBrowserHostedMode()) {
        setActiveTab('library');
      }
    } catch (err) {
      showToast(`Import error: ${(err as Error).message}`);
    }
  };

  const handleDropApkPath = async (filePath: string) => {
    try {
      const imported = await window.droiddeck.importApkPath(filePath);
      await refreshLibrary();
      showToast(`Imported ${imported.appName} (${imported.packageName})`);
      if (isDeviceOnline) {
        await handleInstallAndLaunch(imported, true);
      } else if (isBrowserHostedMode()) {
        setActiveTab('library');
      }
    } catch (err) {
      showToast(`APK parse error: ${(err as Error).message}`);
    }
  };

  const handleToggleOrientation = async () => {
    if (!activeDevice || !isDeviceOnline) return;
    const next = !landscape;
    setLandscape(next);
    try {
      await window.droiddeck.setOrientation(activeDevice.serial, next);
    } catch (err) {
      showToast(`Orientation error: ${(err as Error).message}`);
    }
  };

  const handleProvision = async (systemImage: string, avdName: string) => {
    setProvisioning(true);
    try {
      const nextEnv = await window.droiddeck.provisionRuntime(systemImage, avdName);
      setEnv(nextEnv);
      setLaunchOptions((o) => ({ ...o, avdName }));
      showToast('Android runtime provisioned and AVD created.');
    } catch (err) {
      showToast(`Setup failed: ${(err as Error).message}`);
    } finally {
      setProvisioning(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">
            <Cpu size={17} />
          </div>
          <div>
            <span>DroidDeck</span>
            <span
              style={{
                fontSize: 11,
                color: 'var(--text-muted)',
                fontWeight: 500,
                marginLeft: 8,
              }}
            >
              PC Android Emulator
            </span>
          </div>
        </div>

        <div className="topbar-controls">
          <span className={`pill ${isDeviceOnline ? 'online' : 'warn'}`}>
            {isDeviceOnline
              ? `Online: ${activeDevice.model || activeDevice.serial}`
              : isBrowserHostedMode()
                ? 'Web APK Inspector'
                : emulatorRunning
                  ? 'Booting Android...'
                  : 'Emulator Offline'}
          </span>

          {isBrowserHostedMode() && (
            <a
              className="btn"
              href="https://github.com/sabhyamtrivedycoder/droiddeck"
              target="_blank"
              rel="noreferrer"
              style={{ textDecoration: 'none' }}
            >
              Desktop Repo
            </a>
          )}

          {env && env.avds.length > 0 && (
            <select
              className="select"
              value={launchOptions.avdName}
              onChange={(e) => setLaunchOptions((o) => ({ ...o, avdName: e.target.value }))}
            >
              {env.avds.map((avd) => (
                <option key={avd.name} value={avd.name}>
                  AVD: {avd.name}
                </option>
              ))}
            </select>
          )}

          {env && env.devices.length > 1 && (
            <select
              className="select"
              value={activeDevice?.serial || ''}
              onChange={(e) => setSelectedSerial(e.target.value)}
            >
              {env.devices.map((d) => (
                <option key={d.serial} value={d.serial}>
                  {d.serial} ({d.state})
                </option>
              ))}
            </select>
          )}

          {!emulatorRunning && !isDeviceOnline ? (
            <button className="btn btn-success" onClick={handleBootEmulator}>
              <Play size={14} /> Boot Emulator
            </button>
          ) : (
            <button className="btn btn-danger" onClick={handleStopEmulator}>
              <Square size={14} /> Stop Emulator
            </button>
          )}

          <button className="btn btn-primary" onClick={handlePickApk}>
            <FolderOpen size={14} /> Open APK
          </button>
        </div>
      </header>

      <div className="workspace">
        <nav className="rail">
          <button
            className={`rail-btn ${activeTab === 'emulator' ? 'active' : ''}`}
            onClick={() => setActiveTab('emulator')}
          >
            <Smartphone size={20} />
            <span>Display</span>
          </button>
          <button
            className={`rail-btn ${activeTab === 'library' ? 'active' : ''}`}
            onClick={() => setActiveTab('library')}
          >
            <Layers size={20} />
            <span>APKs ({library.length})</span>
          </button>
          <button
            className={`rail-btn ${activeTab === 'apps' ? 'active' : ''}`}
            onClick={() => setActiveTab('apps')}
          >
            <Package size={20} />
            <span>Apps</span>
          </button>
          <button
            className={`rail-btn ${activeTab === 'console' ? 'active' : ''}`}
            onClick={() => setActiveTab('console')}
          >
            <Terminal size={20} />
            <span>Console</span>
          </button>
          <button
            className={`rail-btn ${activeTab === 'setup' ? 'active' : ''}`}
            onClick={() => setActiveTab('setup')}
          >
            <Settings size={20} />
            <span>Runtime</span>
          </button>
        </nav>

        <main className="main-area">
          {activeTab === 'emulator' && (
            <div className="emulator-layout">
              <DeviceViewport
                device={activeDevice}
                env={env}
                streaming={streaming}
                setStreaming={setStreaming}
                landscape={landscape}
                onToggleOrientation={handleToggleOrientation}
                onBootDefault={handleBootEmulator}
                onOpenSetup={() => setActiveTab('setup')}
                onDropApkFile={handleDropApkPath}
                onActionToast={showToast}
                emulatorRunning={emulatorRunning}
              />

              <aside className="side-inspector">
                <div className="panel-card">
                  <div className="panel-title">Quick APK Launcher</div>
                  <button className="btn btn-primary" onClick={handlePickApk}>
                    <UploadCloud size={15} /> Install &amp; Run .APK
                  </button>
                  {library.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Drag any .apk onto the phone screen or click above to import and launch.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {library.slice(0, 6).map((apk) => (
                        <div
                          key={apk.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            padding: '6px 8px',
                            borderRadius: 8,
                            background: 'var(--bg-panel)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: 12.5,
                                fontWeight: 600,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {apk.appName}
                            </div>
                            <div
                              style={{
                                fontSize: 10.5,
                                color: 'var(--text-muted)',
                                fontFamily: 'monospace',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {apk.packageName}
                            </div>
                          </div>
                          <button
                            className="btn btn-primary"
                            style={{ padding: '4px 8px', fontSize: 11.5 }}
                            disabled={!isDeviceOnline || busyApkId === apk.id}
                            onClick={() => handleInstallAndLaunch(apk, true)}
                          >
                            {busyApkId === apk.id ? '...' : 'Run'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="panel-card">
                  <div className="panel-title">Instance Telemetry</div>
                  <div className="kv-row">
                    <span className="kv-label">Active AVD</span>
                    <span className="kv-val">{launchOptions.avdName}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-label">Memory / CPU</span>
                    <span className="kv-val">
                      {launchOptions.ramMb} MB / {launchOptions.cores}c
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-label">Renderer</span>
                    <span className="kv-val">{launchOptions.gpuMode}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-label">Mode</span>
                    <span className="kv-val">
                      {launchOptions.headless ? 'Docked Stream' : 'Native Window + Bridge'}
                    </span>
                  </div>
                </div>

                <div className="panel-card">
                  <div className="panel-title">PC Controls</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                    Click anywhere on the docked viewport to tap. Drag across the display to
                    swipe or scroll. Use the right strip for Home, Back, Rotation, and Screenshots.
                  </div>
                </div>
              </aside>
            </div>
          )}

          {activeTab === 'library' && (
            <ApkLibraryView
              library={library}
              activeDevice={activeDevice}
              busyId={busyApkId}
              onPickApk={handlePickApk}
              onDropApkPath={handleDropApkPath}
              onInstallAndLaunch={handleInstallAndLaunch}
              onRemoveApk={async (id) => {
                const updated = await window.droiddeck.removeApk(id);
                setLibrary(updated);
                showToast('Removed APK from library.');
              }}
            />
          )}

          {activeTab === 'apps' && (
            <DeviceAppsView device={activeDevice} onActionToast={showToast} />
          )}

          {activeTab === 'console' && (
            <ConsoleView
              device={activeDevice}
              logcatLines={logcatLines}
              emulatorLogs={emulatorLogs}
              logcatActive={logcatActive}
              onToggleLogcat={async () => {
                if (!activeDevice) return;
                if (logcatActive) {
                  await window.droiddeck.stopLogcat();
                  setLogcatActive(false);
                } else {
                  await window.droiddeck.startLogcat(activeDevice.serial);
                  setLogcatActive(true);
                }
              }}
              onClearLogcat={() => setLogcatLines([])}
            />
          )}

          {activeTab === 'setup' && (
            <RuntimeSetupView
              env={env}
              progress={provisionProgress}
              provisioning={provisioning}
              launchOptions={launchOptions}
              setLaunchOptions={setLaunchOptions}
              onProvision={handleProvision}
              onCreateAvd={async (name, img, profile) => {
                try {
                  const next = await window.droiddeck.createAvd(name, img, profile);
                  setEnv(next);
                  setLaunchOptions((o) => ({ ...o, avdName: name }));
                  showToast(`Created AVD "${name}"`);
                } catch (err) {
                  showToast(`AVD error: ${(err as Error).message}`);
                }
              }}
              onRefreshEnv={refreshEnvironment}
              onConnectAdb={async (hostPort) => {
                try {
                  const res = await window.droiddeck.connectAdb(hostPort);
                  showToast(res);
                  refreshEnvironment();
                } catch (err) {
                  showToast(`ADB connect failed: ${(err as Error).message}`);
                }
              }}
            />
          )}
        </main>
      </div>

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 18,
            right: 22,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--accent)',
            color: 'var(--text-primary)',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
            zIndex: 100,
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
};
