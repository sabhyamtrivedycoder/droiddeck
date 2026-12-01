import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  Circle,
  Download,
  Monitor,
  Play,
  Power,
  RotateCw,
  Smartphone,
  Square,
  UploadCloud,
  Volume1,
  Volume2,
} from 'lucide-react';
import type { AdbDevice, DeviceDisplayInfo, RuntimeEnvironment } from '../types';

interface DeviceViewportProps {
  device: AdbDevice | null;
  env: RuntimeEnvironment | null;
  streaming: boolean;
  setStreaming: (v: boolean) => void;
  landscape: boolean;
  onToggleOrientation: () => void;
  onBootDefault: () => void;
  onOpenSetup: () => void;
  onDropApkFile: (filePath: string) => Promise<void>;
  onActionToast: (msg: string) => void;
  emulatorRunning: boolean;
}

export const DeviceViewport: React.FC<DeviceViewportProps> = ({
  device,
  env,
  streaming,
  setStreaming,
  landscape,
  onToggleOrientation,
  onBootDefault,
  onOpenSetup,
  onDropApkFile,
  onActionToast,
  emulatorRunning,
}) => {
  const [frameSrc, setFrameSrc] = useState<string | null>(null);
  const [displayInfo, setDisplayInfo] = useState<DeviceDisplayInfo>({
    width: 1080,
    height: 2400,
    density: 420,
  });
  const [fps, setFps] = useState<number>(0);
  const [draggingApk, setDraggingApk] = useState(false);
  const [textDraft, setTextDraft] = useState('');

  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const isOnline = device?.state === 'device';

  useEffect(() => {
    if (!device || !isOnline) {
      setFrameSrc(null);
      return;
    }
    window.droiddeck
      .getDisplayInfo(device.serial)
      .then(setDisplayInfo)
      .catch(() => {});
  }, [device?.serial, isOnline]);

  useEffect(() => {
    if (!device || !isOnline || !streaming) {
      setFps(0);
      return;
    }

    let cancelled = false;
    let frames = 0;
    let lastTick = performance.now();

    const loop = async () => {
      while (!cancelled) {
        try {
          const dataUrl = await window.droiddeck.captureFrame(device.serial);
          if (cancelled) break;
          setFrameSrc(dataUrl);
          frames += 1;
          const now = performance.now();
          if (now - lastTick >= 1000) {
            setFps(frames);
            frames = 0;
            lastTick = now;
          }
        } catch {
          await new Promise((r) => setTimeout(r, 700));
        }
        await new Promise((r) => setTimeout(r, 40));
      }
    };

    loop();
    return () => {
      cancelled = true;
    };
  }, [device?.serial, isOnline, streaming]);

  const toDeviceCoords = (clientX: number, clientY: number) => {
    const img = imgRef.current;
    if (!img) return null;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const normX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const devW = img.naturalWidth || displayInfo.width;
    const devH = img.naturalHeight || displayInfo.height;
    return {
      x: Math.round(normX * devW),
      y: Math.round(normY * devH),
    };
  };

  const handlePointerDown = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!device || !isOnline) return;
    const pt = toDeviceCoords(e.clientX, e.clientY);
    if (!pt) return;
    dragStartRef.current = { ...pt, t: performance.now() };
  };

  const handlePointerUp = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!device || !isOnline || !dragStartRef.current) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    const end = toDeviceCoords(e.clientX, e.clientY);
    if (!end) return;

    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    const elapsed = performance.now() - start.t;
    try {
      if (dist < 16) {
        await window.droiddeck.tap(device.serial, end.x, end.y);
      } else {
        await window.droiddeck.swipe(
          device.serial,
          start.x,
          start.y,
          end.x,
          end.y,
          Math.min(1200, Math.max(120, Math.round(elapsed))),
        );
      }
    } catch (err) {
      onActionToast(`Input error: ${(err as Error).message}`);
    }
  };

  const sendKey = async (keyCode: number) => {
    if (!device || !isOnline) return;
    try {
      await window.droiddeck.keyEvent(device.serial, keyCode);
    } catch (err) {
      onActionToast(`Key error: ${(err as Error).message}`);
    }
  };

  const handleScreenshot = async () => {
    if (!device || !isOnline) return;
    try {
      const saved = await window.droiddeck.saveScreenshot(device.serial);
      if (saved) onActionToast(`Screenshot saved to ${saved}`);
    } catch (err) {
      onActionToast(`Screenshot failed: ${(err as Error).message}`);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device || !isOnline || !textDraft) return;
    const value = textDraft;
    setTextDraft('');
    try {
      await window.droiddeck.inputText(device.serial, value);
    } catch (err) {
      onActionToast(`Text input failed: ${(err as Error).message}`);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingApk(true);
  };

  const handleDragLeave = () => setDraggingApk(false);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingApk(false);
    const files = Array.from(e.dataTransfer.files);
    const apk = files.find((f) => f.name.toLowerCase().endsWith('.apk'));
    if (!apk) {
      onActionToast('Drop a valid .apk file to install and launch.');
      return;
    }
    const filePath = window.droiddeck.getPathForFile(apk);
    if (filePath) {
      await onDropApkFile(filePath);
    }
  };

  const hasRuntime = Boolean(env?.emulatorPath && env.avds.length > 0);

  return (
    <div
      className="viewport-stage"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="phone-bezel">
        <div className="phone-screen-wrap">
          {draggingApk && (
            <div className="drop-overlay">
              <UploadCloud size={36} />
              <span>Drop APK to Install &amp; Launch</span>
            </div>
          )}

          {isOnline && frameSrc ? (
            <img
              ref={imgRef}
              src={frameSrc}
              alt="Android Display"
              className="phone-screen-img"
              onMouseDown={handlePointerDown}
              onMouseUp={handlePointerUp}
              draggable={false}
            />
          ) : (
            <div className={`phone-placeholder ${landscape ? 'landscape' : ''}`}>
              <Smartphone size={44} color="#06b6d4" />
              {isOnline && !streaming ? (
                <>
                  <h3>Display Stream Paused</h3>
                  <p>
                    Device <strong>{device?.serial}</strong> is online. Enable live viewport
                    streaming or interact via the native emulator window.
                  </p>
                  <button className="btn btn-primary" onClick={() => setStreaming(true)}>
                    <Monitor size={15} /> Resume Viewport Stream
                  </button>
                </>
              ) : emulatorRunning ? (
                <>
                  <h3>Booting Android OS...</h3>
                  <p>
                    The virtual device is starting up. ADB will attach automatically as soon as
                    Android finishes booting.
                  </p>
                </>
              ) : hasRuntime ? (
                <>
                  <h3>Emulator Ready</h3>
                  <p>
                    Boot your Android virtual device to run any commercial or custom APK directly on
                    your PC.
                  </p>
                  <button className="btn btn-primary" onClick={onBootDefault}>
                    <Play size={15} /> Boot Virtual Device
                  </button>
                </>
              ) : (
                <>
                  <h3>Android Runtime Not Installed</h3>
                  <p>
                    Install the Android Emulator engine and x86_64 system image (with ARM binary
                    translation) in one click, or connect an existing ADB/WSA device.
                  </p>
                  <button className="btn btn-primary" onClick={onOpenSetup}>
                    <Download size={15} /> Setup Android Runtime
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="hardware-strip" title="Android Hardware Controls">
        <button
          className="btn btn-icon"
          title="Back (Key 4)"
          disabled={!isOnline}
          onClick={() => sendKey(4)}
        >
          <ChevronLeft size={17} />
        </button>
        <button
          className="btn btn-icon"
          title="Home (Key 3)"
          disabled={!isOnline}
          onClick={() => sendKey(3)}
        >
          <Circle size={15} />
        </button>
        <button
          className="btn btn-icon"
          title="Recent Apps (Key 187)"
          disabled={!isOnline}
          onClick={() => sendKey(187)}
        >
          <Square size={14} />
        </button>
        <div style={{ height: 1, background: 'var(--border)', margin: '2px 0' }} />
        <button
          className="btn btn-icon"
          title="Volume Up"
          disabled={!isOnline}
          onClick={() => sendKey(24)}
        >
          <Volume2 size={16} />
        </button>
        <button
          className="btn btn-icon"
          title="Volume Down"
          disabled={!isOnline}
          onClick={() => sendKey(25)}
        >
          <Volume1 size={16} />
        </button>
        <button
          className="btn btn-icon"
          title="Rotate Portrait / Landscape"
          disabled={!isOnline}
          onClick={onToggleOrientation}
        >
          <RotateCw size={16} />
        </button>
        <button
          className="btn btn-icon"
          title="Save Screenshot"
          disabled={!isOnline}
          onClick={handleScreenshot}
        >
          <Camera size={16} />
        </button>
        <button
          className="btn btn-icon"
          title="Power / Wake"
          disabled={!isOnline}
          onClick={() => sendKey(26)}
        >
          <Power size={16} />
        </button>
      </div>

      {isOnline && (
        <div
          style={{
            position: 'absolute',
            bottom: 14,
            left: 18,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'rgba(16, 21, 32, 0.92)',
            border: '1px solid var(--border)',
            padding: '6px 10px',
            borderRadius: 10,
          }}
        >
          <span className="pill online">{streaming ? `${fps} FPS` : 'Stream Off'}</span>
          <button className="btn" style={{ padding: '4px 8px' }} onClick={() => setStreaming(!streaming)}>
            {streaming ? 'Pause Stream' : 'Resume Stream'}
          </button>
          <form onSubmit={handleSendText} style={{ display: 'flex', gap: 6 }}>
            <input
              className="input"
              style={{ width: 170, padding: '4px 8px' }}
              placeholder="Type text to Android..."
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
            />
            <button type="submit" className="btn" style={{ padding: '4px 8px' }}>
              Send
            </button>
            <button
              type="button"
              className="btn"
              style={{ padding: '4px 8px' }}
              onClick={() => sendKey(66)}
            >
              Enter
            </button>
            <button
              type="button"
              className="btn"
              style={{ padding: '4px 8px' }}
              onClick={() => sendKey(67)}
            >
              Del
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
