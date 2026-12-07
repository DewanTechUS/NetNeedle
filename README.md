# NetNeedle

A simple internet speed app with two tools:

- **Speed test:** tap **Run speed test** and within about 20 seconds you see your download speed, upload speed and ping, plus a plain-English line about what your connection is good for.
- **Live monitor:** see how fast your device is downloading and uploading *right now* across all apps, with a 60-second chart and running totals. On desktop it keeps running in the tray or menu bar. On Android it can show your live speed in the status bar.

Light and dark mode, phone / tablet / desktop layouts, no accounts, ads or tracking.

**Live demo:** `https://dewantechus.github.io/NetNeedle/`
Add `?run` (`…/NetNeedle/?run`) to start a speed test as soon as the page opens, or `#monitor` to open the monitor tab.

## What works where

| | Speed test | Live monitor | Runs in the background |
|---|---|---|---|
| **Website** (any browser) | ✅ | Explains why the app is needed, with download links | – |
| **Windows / macOS / Linux** app | ✅ | ✅ whole computer | ✅ tray icon shows your live speed (macOS: text in the menu bar) |
| **Android** phones & tablets | ✅ | ✅ whole device, Wi-Fi + mobile data | ✅ optional status-bar speed meter |
| **iPhone & iPad** | ✅ | ✅ whole device while the app is open | iOS doesn't allow it |

Browsers can't see a device's total traffic, which is why the monitor needs the installed app.

## How it works

**Speed test:**
1. **Ping:** 10 tiny requests to the nearest test server. The server's own processing time is subtracted.
2. **Download:** 4 parallel connections stream test data for 8 seconds. The first 1.5 s of ramp-up is left out of the result.
3. **Upload:** the same in reverse with random (incompressible) data. Each direction stops early at 250 MB to spare mobile data plans.

The test server is Cloudflare's public speed endpoint by default. To use your own, deploy [server/worker.js](server/worker.js) and change [web/config.js](web/config.js).

**Live monitor:** the app reads the operating system's byte counters once a second and turns the change into a speed. Every platform uses its own native code:

| Platform | Code | Where the numbers come from |
|---|---|---|
| Windows / macOS / Linux | [src-tauri/src/meter.rs](src-tauri/src/meter.rs) | Network adapter counters via `sysinfo`, skipping loopback, VPN tunnels and virtual adapters so nothing is counted twice |
| Android | [plugins/net-monitor/android](plugins/net-monitor/android/src/main/java/com/netneedle/netmonitor) | `TrafficStats`. The status-bar meter is a foreground service that draws the speed as the notification icon. |
| iOS | [plugins/net-monitor/ios](plugins/net-monitor/ios/Sources/NetMonitorPlugin/NetMonitorPlugin.swift) | Interface counters (`getifaddrs`) for Wi-Fi and cellular |

## Project layout

```
web/                    The app's interface, shared by every platform
  index.html            Page structure (two tabs)
  styles.css            Design: light + dark, phone / tablet / desktop
  app.js                Speed-test screen, tabs, history, sharing
  speedtest.js          Speed-test engine (no dependencies)
  monitor.js            Live-monitor screen: reads the native counters
  config.js             Which speed-test server to use
  sw.js                 Offline support for the website / installed web app
  privacy.html          Privacy policy (also used for the store listings)
  vendor/capacitor.js   Lets the mobile apps reach their native code
plugins/net-monitor/    Native monitor for Android (Java) and iOS (Swift)
src-tauri/              Desktop app: Windows, macOS, Linux (Rust)
android/  ios/          Generated mobile projects (open in Android Studio / Xcode)
assets/                 Icon + splash sources for the mobile apps
scripts/                Icon generator, local preview server
server/                 Optional self-hosted speed-test server
.github/workflows/      Website deploy + builds for every platform
docs/PUBLISHING.md      Step-by-step: website, Google Play, App Store, desktop
```

## Run and build

Requires Node.js 24+.

```bash
npm install
npm run dev                  # website at http://localhost:5173

# Android: needs Android Studio
npm run mobile:sync && npm run android:open

# iPhone / iPad: needs a Mac with Xcode
npm run mobile:sync && npm run ios:open

# Desktop: needs Rust (https://rustup.rs) and, on Windows, the Visual Studio C++ build tools
npm run desktop:dev          # run it
npm run desktop:build        # make an installer for this computer
```

After changing anything in `web/`, run `npm run mobile:sync` before rebuilding the mobile apps.

**You don't have to build the desktop apps yourself.** Every push to `main` builds all platforms on GitHub (see the **Actions** tab). Pushing a version tag publishes a downloadable release:

```bash
git tag v1.0.0 && git push origin v1.0.0
```

Full store instructions: [docs/PUBLISHING.md](docs/PUBLISHING.md).

## License

All rights reserved. Choose a license before accepting outside contributions.
