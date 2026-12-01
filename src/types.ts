import type { DroidDeckApi } from '../electron/preload';

export type {
  AdbDevice,
  ApkMetadata,
  AvdProfile,
  DeviceDisplayInfo,
  EmulatorLaunchOptions,
  InstalledAppInfo,
  ProvisionProgress,
  RuntimeEnvironment,
} from '../electron/types';

declare global {
  interface Window {
    droiddeck: DroidDeckApi;
  }
}
