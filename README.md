# Nexus AI

Nexus AI is a lightweight browser for Android, Linux, Windows and macOS for using AI websites with their normal websites and accounts. It does not use API keys, an AI backend, or local language models. On desktop each provider runs in its own persistent Electron session, so sign-ins and site data remain separate; on Android each website gets its own WebView with persistent cookies.

## Download

Grab the latest build from [GitHub Releases](https://github.com/yoshi507/nexus-ai/releases):

- **Android:** `Nexus-AI-1.3.0-android.apk` (Android 8.0+, candidate until tested on a real phone)
- **Linux x64:** `.AppImage` (any distro) or `.deb` (Debian, Ubuntu, Linux Mint)
- **Linux arm64:** `-linux-arm64.AppImage` / `-linux-arm64.deb` / `.tar.gz` for 64-bit Raspberry Pi OS and other arm64 Linux (candidate, Pi test pending)
- **Windows:** `-setup.exe` installer or `-portable.exe` (x64)
- **macOS:** `.dmg` for Apple Silicon (`arm64`) or Intel (`x64`); `.zip` versions are also provided

The Windows and macOS builds are not code-signed. Windows SmartScreen may warn — choose **More info → Run anyway**. On macOS, right-click the app and choose **Open** the first time (or allow it under System Settings → Privacy & Security).

On Linux Mint / Debian / Ubuntu:

```sh
wget https://github.com/yoshi507/nexus-ai/releases/download/v1.3.0/Nexus-AI-1.3.0-linux-amd64.deb
sudo apt install ./Nexus-AI-1.3.0-linux-amd64.deb
```

Or the AppImage:

```sh
wget https://github.com/yoshi507/nexus-ai/releases/download/v1.3.0/Nexus-AI-1.3.0-linux-x86_64.AppImage
chmod +x Nexus-AI-1.3.0-linux-x86_64.AppImage
./Nexus-AI-1.3.0-linux-x86_64.AppImage
```

## Android

Nexus AI for Android is a native Kotlin/Jetpack Compose app (in `android/`)
with the same six websites plus custom HTTPS sites. Tap ☰ for the pop-out
sidebar to choose a website; **Settings** is at the bottom of the sidebar.
Sign-ins persist as cookies, each website keeps its own page and back
history while the app is open, and you can add/edit/remove websites, switch
each site between its mobile and desktop version, download files, upload
files, and use camera/microphone for voice chat (the site asks first, and
Android asks too). Settings covers theme, accent colour, the default
mobile/desktop view, and clearing cookies/cache. No tracking, no ads.

Install on your phone:

1. Download `Nexus-AI-1.3.0-android.apk` from
   [GitHub Releases](https://github.com/yoshi507/nexus-ai/releases) on the phone.
2. Open it from Files/Downloads and tap **Install**. The first time, Android
   asks to allow installs from that app — allow it, then tap Install again.
3. Open **Nexus AI**, tap ☰, pick a website and sign in on the site itself.

Honest limits: some providers (Google in particular) sometimes block
sign-in inside embedded web views — if a sign-in will not complete in the
app, use **Open in browser** from the ⋮ menu for that site. Android shares
one cookie store across the app, so cookies are not partitioned per website
like the desktop sessions, and removing a website does not delete its
cookies (Settings → Clear cookies signs out everywhere). Downloads
generated inside a page (`blob:` URLs) cannot be saved from a WebView; open
the page in your browser for those. The APK is signed with a stable key, so
future versions install over the top.

Build it from source with `cd android && bash gradlew testDebugUnitTest
assembleDebug` (JDK 17). See `android/README.md`.

## Requirements (from source)

- Linux, Windows or macOS desktop
- Node.js 20 or newer and npm
- For graphical Linux systems, the shared libraries required by Electron (including GTK 3, libnotify, and libnss3)

## Install and run

```sh
npm install
npm run dev
```

The first launch opens the six included providers. Sign in directly on each website. Nexus AI does not ask for or store website passwords. `npm start` also compiles the app and launches it.

## Using Nexus AI

- Select a provider in the sidebar. Its sign-in is saved in a provider-specific persistent session. Hidden websites **hibernate** after a configurable idle time (Settings → *Hibernate hidden websites*, default 10 minutes) to free memory: the page closes but the sign-in stays saved, and the site reloads when you open it again. Hibernated websites show a ☾ in the sidebar. Set it to *Never* to keep every website loaded.
- Use the toolbar to navigate backward or forward, refresh the site, or open the current page in your default browser.
- Open **Settings** to choose a theme, edit or remove providers, or clear a provider's saved cookies and website data.
- **Liquid glass** appearance (Settings → *Liquid glass*): translucent frosted sidebar, toolbar and dialogs. Choose **Solid** on older computers or if you prefer no transparency.
- **Browser basics**: address bar with search (Ctrl/Cmd+L), back/forward/reload/stop, sign-in popups, downloads with progress, find in page (Ctrl/Cmd+F), zoom remembered per website (Ctrl/Cmd +/−/0), right-click menus, copy/cut/paste (including pasting images/files into sites that accept them), fullscreen (F11), print (Ctrl/Cmd+P), save page (Ctrl/Cmd+S), and Ctrl/Cmd+Tab or Ctrl/Cmd+1–9 to switch websites.
- Voice chat works on provider sites: microphone/camera, audio playback and output-device selection are granted to HTTPS provider pages (see *Security and privacy*). Screen sharing asks you to pick a screen or window first.
- Add custom providers using an HTTPS website address. Website providers are regular browser sessions; sites may restrict embedded use or require you to continue in your external browser.

Nexus AI is not a full general-purpose browser: it has no extensions, account sync, built-in password manager, bookmarks/history pages, or HTTP basic-auth dialog. For those, use **Open in browser**.

Provider definitions, theme, liquid-glass choice and per-website zoom are saved in Electron's application user-data directory. Website session data is stored separately by Electron for each provider in that same user-data area. Removing a provider clears its saved site data.

## Build

```sh
npm run build:linux   # AppImage + .deb
npm run build:win     # NSIS installer + portable .exe
npm run build:mac     # .dmg + .zip (arm64 and x64)
```

Each command compiles the TypeScript sources, generates the app icon, and
packages into `release/`. Build on the target operating system (the release
workflow builds desktop and Android on GitHub Actions). To run the tests:

```sh
npm test
```

## Security and privacy

Website views use separate `persist:` session partitions with context isolation, sandboxing, web security, and Node integration disabled. Each provider session has an explicit permission policy (`src/main/permissions.ts`): HTTPS provider pages are granted microphone/camera, audio output selection, notifications, fullscreen, clipboard read/write (for paste buttons and image/file paste) and embedded sign-in storage access so voice chat works, while geolocation, screen capture, HID/serial/USB/Bluetooth device access are denied. The app's own window is granted no web permissions. The application does not inject scripts into provider websites, bypass their authentication or security controls, or transmit your website credentials.
