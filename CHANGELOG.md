# Changelog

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
