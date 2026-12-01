import React, { useEffect, useState } from 'react';
import { Play, RefreshCw, Search, Square, Trash2 } from 'lucide-react';
import type { AdbDevice, InstalledAppInfo } from '../types';

interface DeviceAppsViewProps {
  device: AdbDevice | null;
  onActionToast: (msg: string) => void;
}

export const DeviceAppsView: React.FC<DeviceAppsViewProps> = ({ device, onActionToast }) => {
  const [packages, setPackages] = useState<InstalledAppInfo[]>([]);
  const [includeSystem, setIncludeSystem] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);

  const isOnline = device?.state === 'device';

  const refresh = async () => {
    if (!device || !isOnline) {
      setPackages([]);
      return;
    }
    setLoading(true);
    try {
      const list = await window.droiddeck.listPackages(device.serial, includeSystem);
      setPackages(list);
    } catch (err) {
      onActionToast(`Failed to list packages: ${(err as Error).message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, [device?.serial, isOnline, includeSystem]);

  const filtered = packages.filter((p) =>
    p.packageName.toLowerCase().includes(query.toLowerCase().trim()),
  );

  return (
    <div className="scroll-page">
      <div className="page-header">
        <div>
          <h2>Installed Android Packages</h2>
          <p>
            Manage apps installed inside the active Android instance ({device?.serial || 'No device'}
            ).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
            <input
              type="checkbox"
              checked={includeSystem}
              onChange={(e) => setIncludeSystem(e.target.checked)}
            />
            Include System Packages
          </label>
          <button className="btn" disabled={!isOnline || loading} onClick={refresh}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <Search size={16} color="#64738f" />
        <input
          className="input"
          style={{ flex: 1, maxWidth: 420 }}
          placeholder="Filter by package name (e.g. com.example.app)..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <span className="pill">{filtered.length} packages</span>
      </div>

      {!isOnline ? (
        <div className="panel-card">
          <div style={{ color: 'var(--text-secondary)' }}>
            Boot an emulator or connect an Android device over ADB to view installed packages.
          </div>
        </div>
      ) : (
        <div className="panel-card" style={{ padding: 0, overflow: 'hidden' }}>
          {filtered.map((pkg) => (
            <div
              key={pkg.packageName}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                borderBottom: '1px solid var(--border)',
                gap: 12,
              }}
            >
              <span style={{ fontFamily: 'monospace', fontSize: 13 }}>{pkg.packageName}</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  className="btn btn-primary"
                  style={{ padding: '5px 10px' }}
                  onClick={async () => {
                    try {
                      await window.droiddeck.launchApp(device.serial, pkg.packageName);
                      onActionToast(`Launched ${pkg.packageName}`);
                    } catch (err) {
                      onActionToast((err as Error).message);
                    }
                  }}
                >
                  <Play size={13} /> Launch
                </button>
                <button
                  className="btn"
                  style={{ padding: '5px 10px' }}
                  onClick={async () => {
                    await window.droiddeck.forceStopApp(device.serial, pkg.packageName);
                    onActionToast(`Force-stopped ${pkg.packageName}`);
                  }}
                >
                  <Square size={13} /> Stop
                </button>
                <button
                  className="btn btn-danger"
                  style={{ padding: '5px 10px' }}
                  onClick={async () => {
                    const out = await window.droiddeck.uninstallApp(device.serial, pkg.packageName);
                    onActionToast(`Uninstall ${pkg.packageName}: ${out}`);
                    refresh();
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
