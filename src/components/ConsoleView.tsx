import React, { useState } from 'react';
import { Play, Square, Terminal, Trash2 } from 'lucide-react';
import type { AdbDevice } from '../types';

interface ConsoleViewProps {
  device: AdbDevice | null;
  logcatLines: string[];
  emulatorLogs: string[];
  logcatActive: boolean;
  onToggleLogcat: () => Promise<void>;
  onClearLogcat: () => void;
}

export const ConsoleView: React.FC<ConsoleViewProps> = ({
  device,
  logcatLines,
  emulatorLogs,
  logcatActive,
  onToggleLogcat,
  onClearLogcat,
}) => {
  const [filter, setFilter] = useState('');
  const [shellCmd, setShellCmd] = useState('getprop ro.build.version.release');
  const [shellOutput, setShellOutput] = useState('');
  const isOnline = device?.state === 'device';

  const visibleLogcat = logcatLines.filter(
    (line) => !filter.trim() || line.toLowerCase().includes(filter.toLowerCase()),
  );

  const runShell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device || !isOnline || !shellCmd.trim()) return;
    try {
      const res = await window.droiddeck.runShell(device.serial, shellCmd.trim());
      setShellOutput(`$ adb -s ${device.serial} shell ${shellCmd}\n${res || '(no output)'}`);
    } catch (err) {
      setShellOutput(`Error: ${(err as Error).message}`);
    }
  };

  return (
    <div className="scroll-page">
      <div className="page-header">
        <div>
          <h2>ADB Shell &amp; Live Logcat</h2>
          <p>Inspect Android system logs, APK crash traces, and execute ADB shell diagnostics.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={`btn ${logcatActive ? 'btn-danger' : 'btn-primary'}`}
            disabled={!isOnline}
            onClick={onToggleLogcat}
          >
            {logcatActive ? (
              <>
                <Square size={14} /> Stop Logcat
              </>
            ) : (
              <>
                <Play size={14} /> Stream Logcat
              </>
            )}
          </button>
          <button className="btn" onClick={onClearLogcat}>
            <Trash2 size={14} /> Clear
          </button>
        </div>
      </div>

      <div className="panel-card">
        <div className="panel-title">Interactive ADB Shell</div>
        <form onSubmit={runShell} style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1, fontFamily: 'monospace' }}
            value={shellCmd}
            onChange={(e) => setShellCmd(e.target.value)}
            placeholder="e.g. dumpsys activity top | head -n 30"
          />
          <button type="submit" className="btn btn-primary" disabled={!isOnline}>
            <Terminal size={14} /> Execute
          </button>
        </form>
        {shellOutput && (
          <pre className="terminal-box" style={{ maxHeight: 160, whiteSpace: 'pre-wrap' }}>
            {shellOutput}
          </pre>
        )}
      </div>

      <div className="panel-card" style={{ flex: 1, minHeight: 260 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="panel-title">Live Logcat ({visibleLogcat.length} lines)</span>
          <input
            className="input"
            style={{ width: 260 }}
            placeholder="Filter logs (e.g. AndroidRuntime, FATAL)..."
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <div className="terminal-box" style={{ height: 280 }}>
          {visibleLogcat.length > 0
            ? visibleLogcat.slice(-400).join('\n')
            : 'Start Logcat stream while a device is online to inspect live APK output.'}
        </div>
      </div>

      <div className="panel-card">
        <div className="panel-title">Emulator Hypervisor Logs ({emulatorLogs.length} lines)</div>
        <div className="terminal-box" style={{ maxHeight: 160 }}>
          {emulatorLogs.length > 0
            ? emulatorLogs.slice(-150).join('\n')
            : 'No emulator process logs yet.'}
        </div>
      </div>
    </div>
  );
};
