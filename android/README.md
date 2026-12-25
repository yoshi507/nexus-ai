# Nexus AI for Android

Native Kotlin + Jetpack Compose port of Nexus AI. Same idea as the desktop
app: your AI websites (ChatGPT, Grok, Google Gemini, Claude, Perplexity,
Microsoft Copilot — the exact list from `src/main/providers.ts`) plus any
custom HTTPS sites, each in its own WebView with persistent cookies, so
sign-ins survive closing the app.

- Package `com.yoshi507.nexusai`, minSdk 26, targetSdk 35.
- Pop-out drawer sidebar for choosing websites, with Settings at the bottom.
- Add / edit / remove custom websites; mobile or desktop site per website
  or globally; back / forward / reload; address bar (tap the title);
  external links handed to the right app; downloads via DownloadManager;
  file uploads; camera/microphone for voice chat with per-site permission;
  JavaScript dialogs; honest certificate warnings; theme + accent colour;
  clear cookies / cache / all browsing data.
- No tracking, no ads, no demo data. Nexus AI never sees your passwords —
  you sign in on the websites themselves.

## Honest limits

- Some providers (Google in particular) sometimes block sign-in inside
  embedded web views. If a sign-in will not complete in the app, use
  **Open in browser** from the ⋮ menu for that site.
- Android WebViews share one cookie store per app, so unlike the desktop
  app's per-provider sessions, cookies are not partitioned per website and
  removing a website does not delete its cookies (Settings → Clear cookies
  signs out everywhere).
- Downloads generated inside a page (`blob:` URLs) cannot be saved by
  Android from a WebView; open the page in your browser for those.

## Build

```sh
cd android
bash gradlew testDebugUnitTest assembleDebug
```

Release builds are signed with the stable key from the environment
(`NEXUS_KEYSTORE`, `NEXUS_STORE_PASSWORD`, `NEXUS_KEY_ALIAS`,
`NEXUS_KEY_PASSWORD`); CI fails rather than fall back to another key, so
install-over updates keep working. The keystore itself is never committed.

`versionName` in `app/build.gradle.kts` must match `version` in the
repo-root `package.json` (checked in CI).
