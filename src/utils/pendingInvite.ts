/**
 * Remembers an invite token across the Google OAuth redirect.
 *
 * The app is a hash-router SPA on GitHub Pages, so the invite lives in the URL
 * fragment (`#/invite/<token>`). The fragment is never sent to the OAuth
 * provider and is dropped when Supabase redirects back to the site root.
 * Keeping the token in localStorage lets the app restore the invite page after
 * the redirect, even if the browser reloads the tab in between.
 */
export const PENDING_INVITE_KEY = 'huluga_pending_invite';

export function getPendingInvite(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const token = window.localStorage.getItem(PENDING_INVITE_KEY);
    return token && token.trim().length >= 10 ? token.trim() : null;
  } catch {
    return null;
  }
}

export function rememberPendingInvite(token?: string | null): string | null {
  const clean = (token || '').trim();
  if (!clean || clean.length < 10) return getPendingInvite();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PENDING_INVITE_KEY, clean);
    }
  } catch {
    // storage unavailable (private mode) - invite still works while the hash is on the URL
  }
  return clean;
}

export function clearPendingInvite(): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(PENDING_INVITE_KEY);
    }
  } catch {
    // ignore
  }
}

/** Reads an invite token from the current URL hash (`#/invite/<token>`). */
export function readInviteTokenFromLocation(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const hash = window.location.hash || '';
    const match = hash.match(/#\/invite\/([^/?#]+)/i);
    if (!match) return null;
    const token = decodeURIComponent(match[1]);
    return token && token.length >= 10 ? token : null;
  } catch {
    return null;
  }
}

export function rememberPendingInviteFromLocation(): string | null {
  const token = readInviteTokenFromLocation();
  if (token) return rememberPendingInvite(token);
  return getPendingInvite();
}
