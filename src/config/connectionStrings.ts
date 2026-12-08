// ═══════════════════════════════════════════════════════
// FinMatrix Admin — connection copy (the top strip and the screens' offline states)
// ═══════════════════════════════════════════════════════
// The sentences a failed REQUEST carries live with the client, in
// networks/network/networkErrors.ts.

export const CONNECTION = {
  // ── Top strip ──
  offline: 'No internet connection',
  unreachable: "Can't reach FinMatrix right now",
  restored: 'Back online',
  checking: 'Checking…',
  tryAgain: 'Try again',

  // ── A screen that could not load ──
  offlineTitle: "You're offline",
  offlineBody: "Check your Wi-Fi or mobile data. This page reloads by itself when you're back online.",
  unreachableTitle: "Can't reach FinMatrix",
  unreachableBody: "FinMatrix isn't answering right now. This page reloads by itself as soon as it does.",
  sectionOffline: "You're offline. This loads by itself when you're back online.",
  sectionUnreachable: "Can't reach FinMatrix. This loads by itself as soon as it answers.",

  // ── Sign-in, under the strip's own words as the notice title ──
  signInOfflineBody: 'Check your Wi-Fi or mobile data, then sign in again.',
  signInUnreachableBody: 'Your details were not checked. Please try again in a moment.',
} as const;
