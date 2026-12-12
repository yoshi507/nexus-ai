/**
 * Pure browser-behaviour logic for provider views: address-bar input,
 * navigation policy, external protocols, zoom and keyboard shortcuts.
 * Kept free of Electron imports so it is unit-testable.
 */

/** Protocols a provider page may navigate to inside Nexus AI. */
export function isNavigableUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

/**
 * Protocols handed to the operating system (default mail app, dialler,
 * …). Anything not listed — `file:`, `javascript:`, `data:`, custom app
 * schemes a page invents — is refused rather than launched.
 */
const externalProtocols = new Set(['mailto:', 'tel:', 'sms:', 'geo:']);

export function externalUrlToOpen(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return externalProtocols.has(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

const searchUrl = (query: string): string =>
  `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;

/**
 * Turn address-bar text into a URL the way a browser omnibox does:
 * full http(s) URLs pass through, bare domains get https://, and
 * anything else becomes a web search.
 */
export function normalizeAddressInput(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!input) return null;
  if (isNavigableUrl(input)) return new URL(input).toString();
  // Bare host, optionally with port/path/query, e.g. muse.ai/chat
  // (fresh binding: the type guard above narrows `input` to never)
  const text: string = value.trim();
  if (/^[^\s]+\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(text)) {
    const candidate = `https://${text}`;
    if (isNavigableUrl(candidate)) return new URL(candidate).toString();
  }
  if (/^localhost(:\d+)?([/?#]\S*)?$/.test(text)) {
    return new URL(`http://${text}`).toString();
  }
  return searchUrl(text);
}

export const zoomLevels = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;

export function clampZoom(value: unknown): number {
  const zoom = typeof value === 'number' && Number.isFinite(value) ? value : 1;
  return Math.min(3, Math.max(0.5, zoom));
}

/** Next zoom level up (+1) or down (-1) from the current factor. */
export function stepZoom(current: unknown, direction: 1 | -1): number {
  const zoom = clampZoom(current);
  if (direction > 0) {
    return zoomLevels.find((level) => level > zoom + 0.001) ?? zoomLevels[zoomLevels.length - 1];
  }
  const below = [...zoomLevels].reverse().find((level) => level < zoom - 0.001);
  return below ?? zoomLevels[0];
}

export type ShortcutAction =
  | 'reload'
  | 'hard-reload'
  | 'stop'
  | 'back'
  | 'forward'
  | 'find'
  | 'print'
  | 'save-page'
  | 'address'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'fullscreen'
  | 'next-provider'
  | 'previous-provider'
  | { providerIndex: number };

export type ShortcutInput = {
  key: string;
  control?: boolean;
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
  type?: string;
};

/**
 * Map a key press to a browser action, or null to let the page have it.
 * `mod` is Ctrl on Windows/Linux and Cmd on macOS.
 */
export function shortcutAction(input: ShortcutInput): ShortcutAction | null {
  if (input.type && input.type !== 'keyDown') return null;
  const key = input.key.toLowerCase();
  const mod = Boolean(input.control || input.meta);

  if (key === 'f5') return input.shift ? 'hard-reload' : 'reload';
  if (key === 'f11') return 'fullscreen';
  if (key === 'escape') return 'stop';
  if (input.alt && key === 'arrowleft') return 'back';
  if (input.alt && key === 'arrowright') return 'forward';
  if (!mod) return null;

  if (key === 'tab') return input.shift ? 'previous-provider' : 'next-provider';
  if (/^[1-9]$/.test(key)) return { providerIndex: Number(key) - 1 };
  switch (key) {
    case 'r':
      return input.shift ? 'hard-reload' : 'reload';
    case 'f':
      return 'find';
    case 'p':
      return 'print';
    case 's':
      return 'save-page';
    case 'l':
      return 'address';
    case '=':
    case '+':
      return 'zoom-in';
    case '-':
    case '_':
      return 'zoom-out';
    case '0':
      return 'zoom-reset';
    case '[':
      return 'back';
    case ']':
      return 'forward';
    default:
      return null;
  }
}

/** Safe download filename: strip path separators and control chars. */
export function safeDownloadName(value: unknown): string {
  const name = typeof value === 'string' ? value : '';
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : 'download';
}
