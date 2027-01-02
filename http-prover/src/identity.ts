/**
 * Privy linked-account types the circuit understands. Must match circuit/src/identity.nr, including
 * `caseInsensitive` (its CASE_INSENSITIVE table): those values are ASCII-lowercased before hashing,
 * so a request may spell them in any case and the account is located case-insensitively.
 */
export const TYPES = {
  email: { id: 0, key: 'address', caseInsensitive: true },
  phone: { id: 1, key: 'number', caseInsensitive: false },
  google_oauth: { id: 2, key: 'email', caseInsensitive: true },
  twitter_oauth: { id: 3, key: 'username', caseInsensitive: true },
  discord_oauth: { id: 4, key: 'username', caseInsensitive: true },
  github_oauth: { id: 5, key: 'username', caseInsensitive: true },
  linkedin_oauth: { id: 6, key: 'email', caseInsensitive: true },
  apple_oauth: { id: 7, key: 'email', caseInsensitive: true },
  telegram: { id: 8, key: 'username', caseInsensitive: true },
  tiktok_oauth: { id: 9, key: 'username', caseInsensitive: true },
  instagram_oauth: { id: 10, key: 'username', caseInsensitive: true },
  farcaster: { id: 11, key: 'username', caseInsensitive: true },
  wallet: { id: 12, key: 'address', caseInsensitive: false },
} as const;

export type IdentityTypeName = keyof typeof TYPES;

/** Account sources that can prove each identity type (circuit/src/identity.nr can_prove), in
 *  search order: an email may be read from a Google, LinkedIn or Apple login as well. */
export function sourcesFor(type: IdentityTypeName): IdentityTypeName[] {
  return type === 'email' ? ['email', 'google_oauth', 'linkedin_oauth', 'apple_oauth'] : [type];
}

/** Circuit limits. Must match the globals in circuit/src/main.nr. */
export const LIMITS = {
  MAX_HEADER_B64_LEN: 128,
  MAX_B64_LEN: 8000,
  MAX_SIGNING_LEN: 128 + 1 + 8000,
  MAX_VALUE_LEN: 128,
} as const;

/** Index of `iat` among the 11 public inputs (see circuit/src/main.nr). */
export const PUBLIC_INPUT_IAT = 6;
export const PUBLIC_INPUT_COUNT = 11;
