/**
 * For a field a password manager must leave alone: a key, an app's client id or secret, a sign-in code. Browsers and
 * LastPass ignore `autocomplete="off"`, so each manager's own opt-out is named too (Bitwarden honours its own only
 * when the person turned that on). A secret keeps "off" rather than "new-password", which would invite the browser to
 * generate one and to offer saving it; a code takes "one-time-code".
 */
const IGNORED = { "data-lpignore": "true", "data-1p-ignore": "true", "data-bwignore": "true", "data-form-type": "other" } as const;

export const NO_FILL = { autoComplete: "off", ...IGNORED } as const;
export const NO_FILL_SECRET = NO_FILL;
export const NO_FILL_CODE = { autoComplete: "one-time-code", ...IGNORED } as const;
