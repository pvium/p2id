// Payment references are public, event-only metadata. Text memos use up to 31 UTF-8 bytes,
// right-padded with zeros, matching ethers' encodeBytes32String layout.

/** A 32-byte reference as 0x-prefixed lowercase hex (66 characters). */
export type Ref = `0x${string}`;

/** Longest memo: 31 bytes of UTF-8. The 32nd byte is always the zero terminator. */
export const REF_MAX_BYTES = 31;

/** The empty reference: no memo. */
export const ZERO_REF: Ref = `0x${'00'.repeat(32)}`;

export class RefError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RefError';
  }
}

// C0 controls, DEL, C1 controls, and U+FFFD (what a lenient decoder writes for bad UTF-8).
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f�]/;

/**
 * Encode a memo as a reference. Throws RefError for blank text, control characters,
 * or text exceeding 31 UTF-8 bytes.
 */
export function toRef(memo: string): Ref {
  if (typeof memo !== 'string' || memo.trim() === '') {
    throw new RefError('memo must be a non-empty string');
  }
  if (CONTROL_CHARACTERS.test(memo)) {
    throw new RefError('memo must not contain control characters');
  }
  const bytes = new TextEncoder().encode(memo);
  if (bytes.length > REF_MAX_BYTES) {
    throw new RefError(
      `memo is ${bytes.length} bytes of UTF-8; a ref holds at most ${REF_MAX_BYTES} (${bytes.length - REF_MAX_BYTES} too many)`,
    );
  }
  const padded = new Uint8Array(32);
  padded.set(bytes);
  return bytesToHex(padded);
}

/** Alias of {@link toRef}. */
export const refFromString = toRef;

/**
 * Decode a zero-padded UTF-8 memo. Returns null for an empty, invalid or non-text reference.
 */
export function refToString(ref: string | Uint8Array | null | undefined): string | null {
  const bytes = refBytes(ref);
  if (!bytes) return null;
  const end = bytes.indexOf(0);
  if (end <= 0) return null; // no non-empty, zero-terminated text
  for (let i = end + 1; i < 32; i++) {
    if (bytes[i] !== 0) return null; // data after the terminator: not a memo
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end));
  } catch {
    return null;
  }
  return CONTROL_CHARACTERS.test(text) ? null : text;
}

/** Whether the reference decodes as a memo. */
export function isTextRef(ref: string | Uint8Array | null | undefined): boolean {
  return refToString(ref) !== null;
}

/** Whether the value is 32 bytes (hex with or without 0x, or a Uint8Array). */
export function isRef(value: unknown): boolean {
  return refBytes(value) !== null;
}

/** Normalise a 32-byte hex string or Uint8Array to a `Ref`. Throws RefError otherwise. */
export function asRef(value: string | Uint8Array): Ref {
  const bytes = refBytes(value);
  if (!bytes) throw new RefError('ref must be 32 bytes');
  return bytesToHex(bytes);
}

/** The reference as the 32 raw bytes Solana instructions take. */
export function refBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value.length === 32 ? value : null;
  if (typeof value !== 'string') return null;
  const hex = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
  if (hex.length !== 64 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: Uint8Array): Ref {
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return `0x${hex}`;
}
