# Changelog

## 1.3.0

- **Android app.** Native Kotlin/Jetpack Compose port in `android/`
  (`com.yoshi507.nexusai`, Android 8.0+): the same six websites as desktop
  (ChatGPT, Grok, Google Gemini, Claude, Perplexity, Microsoft Copilot)
  plus custom HTTPS sites, each in its own WebView with persistent
  sign-in cookies. Pop-out drawer sidebar for choosing websites with
  Settings at the bottom, add/edit/remove websites, mobile/desktop site
  toggle per website or globally, back/forward/reload, address bar,
  external-link handling, downloads via DownloadManager, file uploads,
  camera/microphone for voice chat with per-site permission, JavaScript
  dialogs, honest certificate warnings, sign-in popups, theme + accent
  colour, and clear cookies/cache/all browsing data. No tracking, no ads,
  no demo data.
- **Honest Android limits.** Some providers (Google in particular)
  sometimes block sign-in inside embedded web views; **Open in browser**
  is offered per site as the fallback. Android shares one cookie store
  across the app, so cookies are not partitioned per website like the
  desktop sessions. Candidate until tested on a real phone.
- **Signing and CI.** The APK is signed with a stable key held outside
  the repo (GitHub Actions secrets); the release workflow fails rather
  than fall back to another key, so install-over updates keep working.
  CI runs the Android unit tests and an emulator smoke test (install,
  install-over, launch, sidebar, settings, add custom website, with
  screenshots). Desktop and Android version numbers are checked to match.
- Desktop is unchanged apart from the version bump; it stays on Electron
  with Linux x64 + arm64, Windows and macOS builds as before.

## 1.2.3

- **Linux arm64 builds.** AppImage, .deb and .tar.gz for 64-bit
  Raspberry Pi OS and other arm64 Linux, alongside the existing x64
  builds. Built on a native arm64 CI runner; package architecture
  verified in CI. Candidate until tested on a real Raspberry Pi.
  The app stays on Electron; no other user-facing changes.

## 1.2.2

- **Dependency update.** Electron 45.3.2 → 45.7.0, electron-builder
  26.18.1, TypeScript 5.6.3 → 6.0.3 and @types/node 22.20.8. No
  user-facing changes; the app stays on Electron.

## 1.2.0

- **Voice chat sound fix.** Provider websites now get an explicit
  permission policy for their sessions: microphone/camera (`media`),
  audio output selection (`speaker-selection`), notifications,
  fullscreen, clipboard read/write and embedded sign-in storage access are
  granted to HTTPS provider pages on both of Electron's permission
  paths (request and check), while geolocation, screen capture,
  HID/serial/USB/Bluetooth device access are
  denied instead of inheriting Electron's grant-everything default.
  Provider views also play audio without waiting for a fresh user
  gesture (`autoplayPolicy`), are never audio-muted or
  background-throttled, and on macOS the app asks for microphone/camera
  access properly and ships the required usage descriptions. The Linux
  `.deb` now depends on the PulseAudio/ALSA libraries Chromium needs
  for sound. Previously a voice call could connect with no audible
  reply. Screen sharing asks you to pick a screen/window in a native
  dialog.
- **Liquid glass.** The sidebar, toolbar, dialogs, address/find/
  download bars get a translucent frosted-glass finish with specular
  edges over an aurora backdrop (Settings → *Liquid glass*, on by
  default). Blur is shell-only, never over the provider page, and
  Solid mode / `prefers-reduced-transparency` turn it off for older
  hardware. The choice persists.
- **Proper browser behaviour.** Address bar with search (Ctrl/Cmd+L),
  back/forward/reload/stop, OAuth/sign-in popups in the same session,
  downloads with a save dialog, progress bar, completion notification
  and open/show-in-folder, file uploads, find in page (Ctrl/Cmd+F),
  zoom in/out/reset remembered per website (Ctrl/Cmd +/−/0), right-click
  context menus (links, images, copy/paste, search), fullscreen
  (F11 and site fullscreen), print (Ctrl/Cmd+P), save page
  (Ctrl/Cmd+S), spellcheck, provider switching with Ctrl/Cmd+Tab and
  Ctrl/Cmd+1–9, mailto:/tel: links handed to the OS, and plain-English
  error banners for failed loads, crashes and bad certificates
  (certificates are never silently bypassed). Still not a full
  browser: no extensions, sync, built-in password manager, bookmarks/
  history pages, or HTTP basic-auth dialog (you are told to open those
  sites in your browser instead).
- **Proper icon.** New connected-nodes Nexus icon replaces the "N"
  in-app and the Electron logo in the start menu/taskbar/Dock:
  multi-size Linux icon set with a matching `.desktop` entry
  (`nexus-ai`), Windows `.ico` and macOS `.icns` generated from the
  1024px master, and the window icon set on every platform.

## 1.1.0

- **Provider hibernation.** Hidden websites now close after a configurable
  idle time (Settings → *Hibernate hidden websites*, default 10 minutes,
  can be set to Never) to free the memory their pages were using. The
  provider's persistent session is kept, so sign-ins survive and the site
  reloads at its last page when selected again. The website being viewed
  never hibernates. Hibernated websites show a ☾ in the sidebar, Settings
  shows each website's state (open / loaded in background / hibernated),
  and any loaded background website can be hibernated immediately.
- **Windows builds.** NSIS installer and portable `.exe` (x64).
- **macOS builds.** `.dmg` and `.zip` for Apple Silicon (arm64) and Intel
  (x64), with the standard macOS app menu and reopen behaviour.
- **Linux `.deb`** alongside the AppImage.
- Single-instance behaviour: launching Nexus AI again focuses the existing
  window instead of opening a second copy.
- App icon on all platforms, generated at build time
  (`scripts/generate-icon.js`) so the repo carries no binary assets.
- CI on Linux, Windows and macOS, plus a release workflow that builds all
  three platforms and publishes one GitHub release with every asset.

Windows and macOS builds are unsigned: Windows SmartScreen may warn
(*More info → Run anyway*) and macOS Gatekeeper needs right-click → *Open*
on first launch.

## 1.0.2

- Fix website viewport sizing and the add-website button.

## 1.0.1

- Fix website loading and the add-website flow.

## 1.0.0

- Initial Linux AppImage release: six AI websites (ChatGPT, Grok, Google
  Gemini, Claude, Perplexity, Microsoft Copilot) plus custom HTTPS sites,
  each in its own persistent session.
