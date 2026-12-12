/**
 * Permission policy for provider website sessions.
 *
 * Nexus AI is a wrapper around AI websites, and voice chat is a core
 * feature of those sites: they need the microphone (and sometimes the
 * camera), they need to play audio back, and they may need to pick an
 * output device (`speaker-selection`, used by `setSinkId`).
 *
 * Electron grants *every* permission request by default when no handler
 * is installed, and its permission *check* path is separate from the
 * request path — a site that consults `navigator.permissions.query()`
 * or checks before calling `getUserMedia()` can be told a permission is
 * denied and never ask, leaving a voice call connected but silent.
 * So both handlers are installed explicitly with the same allowlist:
 *
 * Allowed, for HTTPS provider pages only:
 * - `media` — microphone and camera (`getUserMedia`)
 * - `speaker-selection` — choosing the audio output device for calls
 * - `notifications` — reply / call notifications from the site
 * - `fullscreen` — fullscreen video/voice UI
 * - `clipboard-sanitized-write` — the sites' copy buttons
 * - `clipboard-read` — paste buttons and paste-image/file flows that
 *   use the async Clipboard API (`navigator.clipboard.read()`).
 *   Ordinary Ctrl/Cmd+V paste does not need this permission, but
 *   denying it breaks sites that read the clipboard themselves, so
 *   HTTPS provider pages are granted it; treat pasted content the
 *   same as in a normal browser and only paste into sites you trust
 * - `storage-access` / `top-level-storage-access` — embedded sign-in
 *   flows (e.g. "Sign in with Google") that need their cookies
 *
 * Everything else is denied, including geolocation, screen capture
 * (`display-capture`), MIDI, HID/serial/USB device
 * access, pointer/keyboard lock and filesystem access. AI chat sites
 * do not need those, and Electron would otherwise grant them silently.
 */

export const allowedProviderPermissions: ReadonlySet<string> = new Set([
  'media',
  'speaker-selection',
  'notifications',
  'fullscreen',
  'clipboard-sanitized-write',
  'clipboard-read',
  'storage-access',
  'top-level-storage-access'
]);

/** True only for an HTTPS URL/origin with no embedded credentials. */
export function isHttpsUrl(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/**
 * Decide a provider-session permission request or check.
 *
 * `requestingUrl` is the URL (request handler) or origin (check handler)
 * asking for the permission; it must be HTTPS. Provider pages are only
 * ever loaded over HTTPS (see `isValidUrl` in providers.ts), so anything
 * else asking — a stray frame, a `file:`/`data:` document — is denied.
 */
export function isProviderPermissionAllowed(
  permission: unknown,
  requestingUrl: unknown
): boolean {
  return (
    typeof permission === 'string' &&
    allowedProviderPermissions.has(permission) &&
    isHttpsUrl(requestingUrl)
  );
}

/**
 * Which macOS TCC media types a `media` request needs, from the
 * `mediaTypes` detail Electron passes (`'audio'` / `'video'`).
 * Unknown or missing detail asks for both, matching what the site
 * would get from the permission grant itself.
 */
export function macMediaAccessTypes(
  mediaTypes: readonly string[] | undefined
): Array<'microphone' | 'camera'> {
  if (!mediaTypes || mediaTypes.length === 0) return ['microphone', 'camera'];
  const types: Array<'microphone' | 'camera'> = [];
  if (mediaTypes.includes('audio')) types.push('microphone');
  if (mediaTypes.includes('video')) types.push('camera');
  return types.length > 0 ? types : ['microphone', 'camera'];
}
