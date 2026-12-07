# Publishing NetNeedle

This guide covers every place NetNeedle can ship, in the order that makes sense:

1. [Live website (GitHub Pages)](#1-live-website-github-pages): the demo link, and also needed for the store privacy URL
2. [Google Play (Android phones + tablets)](#2-google-play)
3. [Apple App Store (iPhone + iPad)](#3-apple-app-store)
4. [Desktop (Windows, macOS, Linux)](#4-desktop)
5. [Your own test server (recommended before launch)](#5-your-own-test-server)

> **Before the first store upload, pick your final app ID.** It is set to `com.netneedle.app` in `capacitor.config.json` and `src-tauri/tauri.conf.json`. Once an app is published under an ID, the ID can never change. Use a reverse domain you control, such as `com.yourname.netneedle`.

---

## 1. Live website (GitHub Pages)

1. The repository is `https://github.com/DewanTechUS/NetNeedle` (public, which free GitHub Pages needs).
2. Push this folder to it. The `private/` folder and all signing keys are excluded by `.gitignore`.
3. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. Every push to `main` now publishes the `web/` folder. The first deploy takes about a minute.
5. Your link: `https://dewantechus.github.io/NetNeedle/` (`?run` starts a test straight away, `#monitor` opens the monitor tab)

To use a custom domain later, add it under Settings → Pages and add a `CNAME` DNS record pointing to `<username>.github.io`.

**Showing up in Google search:** a standalone app can't appear *inside* Google's own speed test box. To be findable, open [Google Search Console](https://search.google.com/search-console), add the site, and submit the URL. The page already includes the description, social preview tags and app data that Google reads.

---

## 2. Google Play

**You need:** a Google Play Console account (one-time US$25), Android Studio, and about an hour.

### Build
The `android/` project is already in the repo, with icons and the native monitor plugin wired in.
```bash
npm install
npm run mobile:sync        # copies the latest web/ files into the app
npm run android:open       # opens Android Studio
```
> **This computer:** Norton Antivirus inspects secure connections, so Gradle's downloads can fail with a "PKIX path building failed" error or time out. The download timeout in `android/gradle/wrapper/gradle-wrapper.properties` is already raised to 2 minutes. If the certificate error appears in Android Studio, add an exception for Android Studio/Java in Norton's *Web/Mail Shield* settings.

### Sign
In Android Studio: **Build → Generate Signed App Bundle / APK → Android App Bundle → Create new keystore**.
- Save the keystore **outside** the project, or in `private/` (which is never committed).
- Write the keystore path, alias and both passwords into `private/SECRETS.md` right away. **If you lose the upload key, you have to contact Google support to reset it.**
- Choose the **release** variant. Output: `android/app/release/app-release.aab`.

### Store listing
| Item | What to use |
|---|---|
| App name | NetNeedle: Internet Speed Test |
| Short description (80) | Check your download, upload and ping in one tap. Simple, private, ad-free. |
| Category | Tools |
| Icon | `assets/icon-only.png` scaled to 512×512 (or `web/icons/icon-512.png`) |
| Feature graphic | 1024×500, make one from the icon + app name |
| Phone screenshots | at least 2 (take them in the Android emulator) |
| Tablet screenshots | 7" and 10" shots so the app is listed for tablets |
| Privacy policy URL | `https://dewantechus.github.io/NetNeedle/privacy.html` |
| Data safety form | "No data collected", "No data shared" (the monitor only reads byte totals on the device and sends nothing) |
| Ads | No |
| Content rating | Complete the questionnaire. Expect "Everyone". |

### Foreground service declaration (needed for the status-bar meter)
The Android status-bar speed meter runs as a foreground service of type `specialUse`. Play Console asks you to declare it under **App content → Foreground service permissions**:
- **Type:** Special use
- **Description:** "NetNeedle shows the device's live download and upload speed in the status bar. The user turns this on in the app and can turn it off from the app or the notification. It reads only the system's network byte counters."
- **Video:** a short screen recording of switching the meter on in the Live monitor tab, the speed appearing in the status bar, and switching it off from the notification.

If Google ever rejects the declaration, the app still works: remove the toggle by deleting the `<service>` block in `plugins/net-monitor/android/src/main/AndroidManifest.xml`, and the in-app monitor carries on as before.

### Testing requirement for new personal accounts
New **personal** developer accounts must run a **closed test with at least 12 testers for 14 days** before production access is granted. Organization accounts (which need a D-U-N-S number) skip this. Plan for it.

---

## 3. Apple App Store

**You need:** a Mac with Xcode, and an Apple Developer Program membership (US$99/year).

### Build
The `ios/` project is already in the repo (Swift Package Manager, no CocoaPods needed).
```bash
npm install
npm run mobile:sync
npm run ios:open           # opens Xcode
```
In Xcode:
1. Select the **App** target → **Signing & Capabilities** → choose your Team. Keep "Automatically manage signing" on.
2. **General → Supported Destinations:** keep iPhone **and** iPad.
3. Set Version `1.0.0`, Build `1`.
4. **Product → Archive → Distribute App → App Store Connect → Upload**.

### App Store Connect
| Item | What to use |
|---|---|
| Name | NetNeedle: Speed Test |
| Subtitle (30) | Download, upload & ping |
| Category | Utilities |
| Privacy Policy URL | `https://dewantechus.github.io/NetNeedle/privacy.html` |
| App Privacy ("nutrition label") | **Data Not Collected** |
| iPhone screenshots | 6.9" display (1320×2868), from the iPhone 16/17 Pro Max simulator |
| iPad screenshots | 13" display (2064×2752), from the iPad Pro 13" simulator |
| Age rating | 4+ |
| Price | Free |

### Avoiding the "it's just a website" rejection (Guideline 4.2)
Apple rejects apps that only wrap a website. NetNeedle is in a good position:
- All files are bundled inside the app and it opens with no connection.
- It does real on-device work: speed measurement, a native live network monitor, history, and the native share sheet.

In **App Review Notes**, write: *"NetNeedle is a self-contained speed test and live network monitor. All interface code is bundled in the app. The monitor reads the device's network interface byte counters natively (getifaddrs); the network is only used to measure throughput against a speed-test server. No login required."*
If a reviewer still pushes back, adding native haptics (`@capacitor/haptics`) and a home-screen widget are the usual fixes.

---

## 4. Desktop

The desktop app (Windows, macOS, Linux) is built with Tauri: one small installer per system, about 3–6 MB. It has both tabs. It also keeps running in the **tray** when you close the window:
- **Windows / Linux:** the tray icon itself shows your live download speed. Hover it to see both speeds.
- **macOS:** both speeds appear as text in the menu bar.
- Click the tray icon to reopen the window. Right-click → **Quit NetNeedle** to stop it.

### Getting installers (no Rust needed)
Every push to `main` builds all three systems on GitHub (**Actions** tab → *Build apps* → the run → *Artifacts*).
To publish downloads that anyone can grab, tag a version:
```bash
git tag v1.0.0
git push origin v1.0.0
```
A few minutes later, `https://github.com/DewanTechUS/NetNeedle/releases/latest` has the `.msi`/`.exe`, `.dmg`, `.AppImage`/`.deb` and the Android preview APK. The website's "Download" buttons point there.

### Building on your own computer (optional)
Install Rust from https://rustup.rs. On Windows you also need the **Visual Studio Build Tools** with "Desktop development with C++". Then:
```bash
npm install
npm run desktop:dev        # run it
npm run desktop:build      # installer in src-tauri/target/release/bundle/
```

### Signing
- **Windows:** unsigned installers show a SmartScreen warning ("More info → Run anyway"). A code-signing certificate removes it, or publish through the **Microsoft Store** (currently free for individual developers).
- **macOS:** to avoid the "unidentified developer" prompt, sign with a *Developer ID* certificate and notarize (included with the Apple membership).

**Lighter option:** anyone can also install the website from Chrome or Edge (Install icon in the address bar). That version has the speed test only, because browsers can't see device traffic.

---

## 5. Your own test server

By default, tests run against Cloudflare's public speed-test endpoint. It's free, fast and global, but it isn't an official API for third-party apps and could change or be rate-limited. Before a big launch, run your own copy:

```bash
cd server
npx wrangler login          # free Cloudflare account
npx wrangler deploy         # prints https://netneedle-speed.<you>.workers.dev
```
Then edit `web/config.js`:
```js
downURL: 'https://netneedle-speed.<you>.workers.dev/down',
upURL:   'https://netneedle-speed.<you>.workers.dev/up',
providerName: 'NetNeedle',
```
Keep an eye on usage in the Cloudflare dashboard. The free Workers plan allows 100,000 requests a day (one test makes roughly 50–150). Move to the paid plan (US$5/month) as you grow.

---

## Release checklist

- [ ] Final app ID chosen and set in both config files
- [ ] Version bumped in `package.json`, `src-tauri/tauri.conf.json`, Xcode and `android/app/build.gradle`
- [ ] `CACHE` name bumped in `web/sw.js` (for example `netneedle-v3`) so installed web apps update
- [ ] `npm run mobile:sync` run after the last web change
- [ ] Tested on a real phone, a tablet, and on slow mobile data
- [ ] Live monitor checked on each platform; Android status-bar meter switched on and off
- [ ] Version tag pushed (`git tag vX.Y.Z && git push origin vX.Y.Z`) so the downloads page updates
- [ ] Privacy policy link works
- [ ] Keys and passwords recorded in `private/SECRETS.md` **and** backed up somewhere off this computer
