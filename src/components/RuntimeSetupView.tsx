import React, { useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Link2,
  Plus,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import type { EmulatorLaunchOptions, ProvisionProgress, RuntimeEnvironment } from '../types';

interface RuntimeSetupViewProps {
  env: RuntimeEnvironment | null;
  progress: ProvisionProgress | null;
  provisioning: boolean;
  launchOptions: EmulatorLaunchOptions;
  setLaunchOptions: React.Dispatch<React.SetStateAction<EmulatorLaunchOptions>>;
  onProvision: (systemImage: string, avdName: string) => Promise<void>;
  onCreateAvd: (avdName: string, systemImage: string, deviceType: string) => Promise<void>;
  onRefreshEnv: () => Promise<void>;
  onConnectAdb: (hostPort: string) => Promise<void>;
}

const SYSTEM_IMAGE_CHOICES = [
  {
    id: 'system-images;android-34;google_apis;x86_64',
    label: 'Android 14 (API 34) - Google APIs x86_64 + ARM Translation (Recommended)',
  },
  {
    id: 'system-images;android-33;google_apis;x86_64',
    label: 'Android 13 (API 33) - Google APIs x86_64',
  },
  {
    id: 'system-images;android-34;google_apis_playstore;x86_64',
    label: 'Android 14 (API 34) - Google Play Store x86_64',
  },
];

export const RuntimeSetupView: React.FC<RuntimeSetupViewProps> = ({
  env,
  progress,
  provisioning,
  launchOptions,
  setLaunchOptions,
  onProvision,
  onCreateAvd,
  onRefreshEnv,
  onConnectAdb,
}) => {
  const [selectedImage, setSelectedImage] = useState(SYSTEM_IMAGE_CHOICES[0].id);
  const [newAvdName, setNewAvdName] = useState('DroidDeck_Pixel');
  const [deviceProfile, setDeviceProfile] = useState('pixel_6');
  const [adbHostPort, setAdbHostPort] = useState('127.0.0.1:58526');

  const StatusRow = ({ label, value }: { label: string; value: string | null | undefined }) => (
    <div className="kv-row">
      <span className="kv-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {value ? <CheckCircle2 size={14} color="#10b981" /> : <XCircle size={14} color="#ef4444" />}
        {label}
      </span>
      <span className="kv-val">{value || 'Missing'}</span>
    </div>
  );

  return (
    <div className="scroll-page">
      <div className="page-header">
        <div>
          <h2>Android Runtime &amp; Virtual Device Setup</h2>
          <p>
            Provision the full Android OS runtime (OpenJDK 17, Android SDK, Emulator, and x86_64
            System Image) or connect an existing ADB device.
          </p>
        </div>
        <button className="btn" onClick={onRefreshEnv}>
          <RefreshCw size={14} /> Rescan System
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="panel-card">
          <div className="panel-title">Detected PC Toolchain</div>
          <StatusRow label="Android SDK Root" value={env?.sdkRoot} />
          <StatusRow label="ADB Bridge" value={env?.adbPath} />
          <StatusRow label="Android Emulator" value={env?.emulatorPath} />
          <StatusRow label="SDK Manager" value={env?.sdkManagerPath} />
          <StatusRow label="Java 17+ Runtime" value={env?.javaPath} />
          <div className="kv-row">
            <span className="kv-label">Host Memory</span>
            <span className="kv-val">{env ? `${env.hostRamGb} GB RAM` : '-'}</span>
          </div>
        </div>

        <div className="panel-card">
          <div className="panel-title">One-Click Android Runtime Installer</div>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Automatically downloads any missing components into your Android SDK folder and builds
            a ready-to-boot virtual device tuned for your PC hardware.
          </p>
          <select
            className="select"
            value={selectedImage}
            onChange={(e) => setSelectedImage(e.target.value)}
            disabled={provisioning}
          >
            {SYSTEM_IMAGE_CHOICES.map((img) => (
              <option key={img.id} value={img.id}>
                {img.label}
              </option>
            ))}
          </select>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              value={newAvdName}
              onChange={(e) => setNewAvdName(e.target.value.replace(/[^a-zA-Z0-9._-]/g, '_'))}
              placeholder="AVD Name"
              disabled={provisioning}
            />
            <button
              className="btn btn-primary"
              disabled={provisioning}
              onClick={() => onProvision(selectedImage, newAvdName || 'DroidDeck_Pixel')}
            >
              <Download size={14} /> {provisioning ? 'Provisioning...' : 'Install & Create AVD'}
            </button>
          </div>

          {progress && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>{progress.message}</span>
                <span>{progress.percent}%</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
              </div>
              {progress.detail && (
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    fontFamily: 'monospace',
                    wordBreak: 'break-all',
                  }}
                >
                  {progress.detail}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="panel-card">
          <div className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Cpu size={14} /> Emulator Performance Settings
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              RAM Allocation (MB)
              <select
                className="select"
                value={launchOptions.ramMb}
                onChange={(e) =>
                  setLaunchOptions((o) => ({ ...o, ramMb: Number(e.target.value) }))
                }
              >
                <option value={1536}>1536 MB (Low RAM)</option>
                <option value={2048}>2048 MB (Recommended)</option>
                <option value={3072}>3072 MB</option>
                <option value={4096}>4096 MB (High)</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              CPU Cores
              <select
                className="select"
                value={launchOptions.cores}
                onChange={(e) =>
                  setLaunchOptions((o) => ({ ...o, cores: Number(e.target.value) }))
                }
              >
                <option value={2}>2 Cores</option>
                <option value={4}>4 Cores</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              GPU Renderer
              <select
                className="select"
                value={launchOptions.gpuMode}
                onChange={(e) =>
                  setLaunchOptions((o) => ({
                    ...o,
                    gpuMode: e.target.value as EmulatorLaunchOptions['gpuMode'],
                  }))
                }
              >
                <option value="auto">Auto (Hardware Preferred)</option>
                <option value="angle_indirect">ANGLE Direct3D</option>
                <option value="host">Host OpenGL</option>
                <option value="swiftshader_indirect">SwiftShader Software</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              Display Mode
              <select
                className="select"
                value={launchOptions.headless ? 'docked' : 'window'}
                onChange={(e) =>
                  setLaunchOptions((o) => ({ ...o, headless: e.target.value === 'docked' }))
                }
              >
                <option value="window">Native 60fps Window + Side Control</option>
                <option value="docked">Docked Inside DroidDeck Frame</option>
              </select>
            </label>
          </div>
          <div style={{ display: 'flex', gap: 16, fontSize: 12.5, marginTop: 4 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={launchOptions.coldBoot}
                onChange={(e) => setLaunchOptions((o) => ({ ...o, coldBoot: e.target.checked }))}
              />
              Cold Boot
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input
                type="checkbox"
                checked={launchOptions.noAudio}
                onChange={(e) => setLaunchOptions((o) => ({ ...o, noAudio: e.target.checked }))}
              />
              Mute Emulator Audio
            </label>
          </div>
        </div>

        <div className="panel-card">
          <div className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <HardDrive size={14} /> Create Additional AVD / Connect Remote ADB
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <select
              className="select"
              value={deviceProfile}
              onChange={(e) => setDeviceProfile(e.target.value)}
            >
              <option value="pixel_6">Pixel 6 (Phone)</option>
              <option value="pixel_5">Pixel 5 (Compact)</option>
              <option value="pixel_tablet">Pixel Tablet</option>
            </select>
            <button
              className="btn"
              disabled={!env?.avdManagerPath || provisioning}
              onClick={() => onCreateAvd(newAvdName || 'DroidDeck_Custom', selectedImage, deviceProfile)}
            >
              <Plus size={14} /> Create AVD
            </button>
          </div>

          <div style={{ height: 1, background: 'var(--border)', margin: '6px 0' }} />

          <div className="panel-title">Connect Network ADB / WSA / Wireless Phone</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              style={{ flex: 1, fontFamily: 'monospace' }}
              value={adbHostPort}
              onChange={(e) => setAdbHostPort(e.target.value)}
              placeholder="127.0.0.1:58526"
            />
            <button
              className="btn"
              disabled={!env?.adbPath}
              onClick={() => onConnectAdb(adbHostPort)}
            >
              <Link2 size={14} /> Connect ADB
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
