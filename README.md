# DroidDeck - PC Android Emulator & APK Runner

DroidDeck is an Electron + React + TypeScript desktop Android emulator launcher, live interactive viewport, and APK binary manifest inspector for Windows PCs, with a browser-based APK Inspector hosted via GitHub Pages.

- **Hosted Web APK Inspector:** https://sabhyamtrivedycoder.github.io/droiddeck/
- **Repository:** https://github.com/sabhyamtrivedycoder/droiddeck

## Features

- **Real Android OS Execution (Commercial + Custom APKs):** Provisions OpenJDK 17, Android SDK Command-line Tools, `platform-tools` (`adb`), the official hardware-accelerated Android Emulator, and an x86_64 Google APIs system image with ARM binary translation.
- **Drag-and-Drop APK Installer & Launcher:** Drop any `.apk` onto the phone display or APK Library to decode its binary `AndroidManifest.xml` (AXML), extract package metadata, permissions, ABIs, DEX count, and app icon, then install and launch with one click.
- **Interactive PC Viewport + Hardware Controls:** Live display stream with mouse tap/swipe forwarding, text injection, Back/Home/Recents/Volume/Power/Rotation controls, and PNG screenshot export. Supports both Native 60fps Window mode and Docked Stream mode.
- **ADB Shell & Live Logcat:** Built-in `adb shell` command runner, real-time filtered `logcat` viewer, and hypervisor boot logs.
- **Device & AVD Manager:** Tune RAM, CPU cores, and GPU renderer (`auto`, `angle_indirect`, `host`, `swiftshader_indirect`), create custom Pixel/Tablet AVDs, or connect external ADB/WSA targets over TCP.

## Scripts

```bash
npm install
npm test
npm run build
npm run start
```
