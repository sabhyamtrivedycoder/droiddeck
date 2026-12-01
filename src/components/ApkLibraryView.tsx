import React, { useState } from 'react';
import {
  FileCode2,
  FolderOpen,
  Info,
  Play,
  Shield,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { AdbDevice, ApkMetadata } from '../types';

interface ApkLibraryViewProps {
  library: ApkMetadata[];
  activeDevice: AdbDevice | null;
  busyId: string | null;
  onPickApk: () => Promise<void>;
  onDropApkPath: (filePath: string) => Promise<void>;
  onInstallAndLaunch: (apk: ApkMetadata, launchAfter: boolean) => Promise<void>;
  onRemoveApk: (id: string) => Promise<void>;
}

export const ApkLibraryView: React.FC<ApkLibraryViewProps> = ({
  library,
  activeDevice,
  busyId,
  onPickApk,
  onDropApkPath,
  onInstallAndLaunch,
  onRemoveApk,
}) => {
  const [dragging, setDragging] = useState(false);
  const [inspected, setInspected] = useState<ApkMetadata | null>(null);
  const isOnline = activeDevice?.state === 'device';

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.apk')) {
        const p = window.droiddeck.getPathForFile(file);
        if (p) await onDropApkPath(p);
      }
    }
  };

  return (
    <div className="scroll-page">
      <div className="page-header">
        <div>
          <h2>APK Library &amp; Manifest Inspector</h2>
          <p>
            Import any standard or custom Android APK. Binary manifest, ABIs, DEX files, and
            launcher activities are decoded locally.
          </p>
        </div>
        <button className="btn btn-primary" onClick={onPickApk}>
          <FolderOpen size={15} /> Import APK File
        </button>
      </div>

      <div
        className={`apk-dropzone ${dragging ? 'dragging' : ''}`}
        onClick={onPickApk}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <UploadCloud size={32} color="#06b6d4" />
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          Drag and Drop .APK Files Here (or Click to Browse)
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
          Supports universal, x86_64, and ARM APKs from Google Play, APKPure, or custom Android
          Studio builds.
        </div>
      </div>

      {library.length === 0 ? (
        <div className="panel-card" style={{ textAlign: 'center', padding: 36 }}>
          <div style={{ color: 'var(--text-secondary)', fontSize: 14 }}>
            Your APK library is empty. Drop an .apk file above to inspect and install it onto your
            emulator.
          </div>
        </div>
      ) : (
        <div className="apk-grid">
          {library.map((apk) => {
            const isBusy = busyId === apk.id;
            return (
              <div className="apk-card" key={apk.id}>
                <div className="apk-card-head">
                  <div className="apk-icon">
                    {apk.iconDataUrl ? (
                      <img src={apk.iconDataUrl} alt={apk.appName} />
                    ) : (
                      <FileCode2 size={24} color="#06b6d4" />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 14.5,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {apk.appName}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--text-secondary)',
                        fontFamily: 'monospace',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {apk.packageName}
                    </div>
                  </div>
                </div>

                <div className="tag-row">
                  <span className="tag">
                    v{apk.versionName} ({apk.versionCode})
                  </span>
                  <span className="tag">
                    SDK {apk.minSdk}..{apk.targetSdk}
                  </span>
                  <span className="tag">{(apk.fileSizeBytes / 1048576).toFixed(1)} MB</span>
                  {apk.abis.length > 0 ? (
                    apk.abis.map((abi) => (
                      <span className="tag" key={abi}>
                        {abi}
                      </span>
                    ))
                  ) : (
                    <span className="tag">noarch (Java/Kotlin)</span>
                  )}
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                  <button
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    disabled={!isOnline || isBusy}
                    onClick={() => onInstallAndLaunch(apk, true)}
                  >
                    <Play size={14} /> {isBusy ? 'Installing...' : 'Install & Run'}
                  </button>
                  <button
                    className="btn"
                    title="Inspect Manifest & Permissions"
                    onClick={() => setInspected(apk)}
                  >
                    <Info size={14} />
                  </button>
                  <button
                    className="btn btn-danger"
                    title="Remove from Library"
                    onClick={() => onRemoveApk(apk.id)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {inspected && (
        <div className="panel-card" style={{ borderColor: 'var(--accent)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Shield size={16} color="#06b6d4" />
              <strong>Manifest Details: {inspected.fileName}</strong>
            </div>
            <button className="btn" onClick={() => setInspected(null)}>
              Close
            </button>
          </div>
          <div className="kv-row">
            <span className="kv-label">Package Name</span>
            <span className="kv-val">{inspected.packageName}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Launcher Activity</span>
            <span className="kv-val">{inspected.launchableActivity || 'Default Monkey Launch'}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">DEX Bytecode Files</span>
            <span className="kv-val">{inspected.dexFiles.join(', ') || 'None'}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">Native ABIs</span>
            <span className="kv-val">{inspected.abis.join(', ') || 'Pure Dalvik / ART'}</span>
          </div>
          <div className="kv-row">
            <span className="kv-label">SHA-256</span>
            <span className="kv-val">{inspected.sha256}</span>
          </div>
          <div style={{ marginTop: 6 }}>
            <div className="panel-title" style={{ marginBottom: 6 }}>
              Declared Permissions ({inspected.permissions.length})
            </div>
            <div className="terminal-box" style={{ maxHeight: 150 }}>
              {inspected.permissions.length > 0
                ? inspected.permissions.join('\n')
                : 'No permissions declared.'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
