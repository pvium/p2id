import { identityHash as hashIdentity } from './identity.js';
import { resolveIdentityType, type IdentityTypeName } from './identityNames.js';
import type { IdentityType } from './identity.js';
import { P2ID_SCHEME, P2ID_SCHEMES, type P2IDScheme, type P2IDSchemeName } from './p2idConstants.js';

export { P2ID_SCHEME, P2ID_SCHEMES };
export type { P2IDScheme, P2IDSchemeName };
export type { P2IDSolanaScheme, P2IDSolanaFactory, P2IDSolanaFactoryParams, P2IDSolanaVerifier } from './p2idConstants.js';

/** A Pvium environment: `production` (mainnets) or `sandbox` (testnets). Each has its own factories. */
export type P2IDEnvironment = 'production' | 'sandbox';

export function assertEnvironment(env: string): asserts env is P2IDEnvironment {
  if (env !== 'production' && env !== 'sandbox') throw new Error(`unknown environment "${env}"`);
}

/**
 * The constants of an address scheme; defaults to the current one.
 *
 * A scheme fixes the identity domain and vault derivation parameters for each chain family.
 * Changes that move vault addresses require a new scheme. Earlier schemes remain available
 * for deriving existing addresses.
 */
export function p2idScheme(name: P2IDSchemeName | string = P2ID_SCHEME): P2IDScheme {
  const s = (P2ID_SCHEMES as Record<string, P2IDScheme>)[name];
  if (!s) throw new Error(`unknown P2ID scheme "${name}" (known: ${Object.keys(P2ID_SCHEMES).join(', ')})`);
  return s;
}

/**
 * The identity commitment: `sha256(identityDomain ‖ byte(typeId) ‖ normalize(value))`. It is the
 * value proofs bind, the CREATE2 salt of the identity's EVM vault and a seed of its Solana vault,
 * so the same identity has one commitment on every chain.
 */
export function identityHash(
  type: IdentityType | IdentityTypeName,
  value: string,
  scheme: P2IDSchemeName | string = P2ID_SCHEME,
): `0x${string}` {
  return hashIdentity(resolveIdentityType(type), value, p2idScheme(scheme).identityDomain);
}
