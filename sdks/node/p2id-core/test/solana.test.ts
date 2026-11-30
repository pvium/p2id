import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alphaApprovalMessage, associatedTokenAddress, constraintMessage, depositAddress, factoryAddress, factoryParamsHash, fundAccounts,
  implAuthorityAddress, p2idAddress, p2idAddressForHash, policyAddress, policyMintAddress, solanaPrograms, solanaFactory, p2idFundingVerifier, vaultMintAddress, verifierConfigAddress,
  TOKEN_2022_PROGRAM_ID, SYSTEM_PROGRAM_ID, fromBase58, toBase58,
} from '../src/solana/index.js';
import { createProgramAddress, findProgramAddress, isOnCurve } from '../src/solana/pda.js';
import { IdentityType } from '../src/identity.js';

// Every vector below was produced with @solana/web3.js (PublicKey.findProgramAddressSync) and
// node:crypto against the seeds in solana-anchor/README.md "Addresses".
const PROGRAMS = { router: '6H6C79DN1nFPkpt3ZobzrzHqvyLTk8qNFs7GMM11mAMu', policy: '6kABDmgwKTZ9m6DgCNte91cXnZmaTPQF3PSiYu1K9Nur', implementation: '7TExBifS2846TvPGSeAzR6XseXxs1D3YXkHaourqcxTr' };
const VERIFIER = 'FQ51ikftSGhDHtJvcdXE6gtHu3P26wMvuyoBBSvYcHC2';
const AUTHORITY = '11111111111111111111111111111112';
const ATTESTER = 'SysvarC1ock11111111111111111111111111111111';
const PRIVY_KEY = '0x95b9d9d18fbed9f5c3b8aab466271793539be2cbc86a7090dd92f4df600850de3acff34d3319d44a03afdd818474d3551e2b37ee2ff029ceac1ee74924eeb813';
const VK_HASH = '0xe608612d83f1a9d68b67a06a15da20a512ffaabef07129488096985ddccf27b6';
const EMAIL_COMMITMENT = '0xbcda0f09fa9732b2bfdea38199486b654a84e8e06085d7e364af8137f8d7deaf';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const POLICY = 'PHBT6UoVnwSnzeqJjR3fnZ4sWxRNDRr8A4VYAd5Ky53';
const FACTORY = '7v4TqaXZuQZpaQz6QUrzobnLcU1ZcZ7AakhrD7evCthg';
const VAULT = 'GXMwC9Lqtk2scoBxuD2Cgo97EESykv6NqcWstmsCF6Cs';
// Synthetic vectors derive under the sandbox programs; every derivation defaults to production otherwise.
const SB = { environment: 'sandbox' as const };
const PARAMS = {
  signerKeys: [PRIVY_KEY] as const, defaultVerifier: VERIFIER, policy: POLICY, defaultImplementation: PROGRAMS.implementation,
  alphaAttester: ATTESTER, circuitVersion: 2, vkHash: VK_HASH as `0x${string}`, minRefundWindow: 3600, maxRefundWindow: 31536000,
};

test('program-derived addresses match the runtime', () => {
  assert.equal(toBase58(fromBase58(AUTHORITY)), AUTHORITY);
  assert.equal(Buffer.from(fromBase58(AUTHORITY)).toString('hex'), '00'.repeat(31) + '01');
  assert.equal(isOnCurve(fromBase58(AUTHORITY)), false);
  // Wallet keys and vanity ids that happen to decode are on the curve; derived addresses never are.
  assert.equal(isOnCurve(fromBase58('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')), true);
  assert.equal(isOnCurve(fromBase58('SysvarC1ock11111111111111111111111111111111')), true);
  assert.equal(isOnCurve(fromBase58(FACTORY)), false);
  assert.deepEqual(findProgramAddress(['p2id.impl-authority.v1'], PROGRAMS.implementation), { address: '2S4viRtcMdRggL1m93htCVTUTFbMgMbWxu5wNNKLaZmb', bump: 255 });
  assert.equal(createProgramAddress(['p2id.impl-authority.v1', new Uint8Array([255])], PROGRAMS.implementation), '2S4viRtcMdRggL1m93htCVTUTFbMgMbWxu5wNNKLaZmb');
  assert.throws(() => fromBase58('not-a-key'), /not a base58 key/);
  assert.throws(() => fromBase58('1111'), /32-byte key/);
  assert.throws(() => findProgramAddress([new Uint8Array(33)], PROGRAMS.router), /maximum is 32/);
});

test('the scheme records the program ids and the sandbox factory deployed on devnet', () => {
  assert.deepEqual(solanaPrograms(SB), PROGRAMS);
  const recorded = solanaFactory({ environment: 'sandbox' })!;
  assert.equal(recorded.address, 'APiYg1LiaY3Ue3Pr8XHZGoVLYTStzmmkSkepWZ6ey9n8');
  assert.equal(recorded.paramsHash, '0xfbb432774a38be1190f3780d257d2559bac2683a28655b972ff57a6d5de86c9a');
  assert.equal(factoryAddress({ ...SB, authority: recorded.authority, params: recorded.params }).address, recorded.address);
  assert.equal(policyAddress({ ...SB, authority: recorded.authority, feeBps: recorded.policyFeeBps }), '9aq8HoqMmH72eSfGSgquGda8moTqinbRuxgQZH5RQX34');
  assert.equal(verifierConfigAddress(VERIFIER, { environment: 'sandbox' }), '4WeKNeWCoUGefw24WSGYkm4Va7jNw4VHC1vRu9fAE2GR');
  assert.deepEqual(p2idFundingVerifier({ environment: 'sandbox' }), {
    circuitVersion: 2,
    verifier: { program: VERIFIER, zkVerifier: '47XJoTgqXW2QP2zyFYnitcZnDiJVas7wiWCuAzLUKejv', vkHash: VK_HASH },
  });
  const funding = fundAccounts({ identityHash: EMAIL_COMMITMENT, depositId: 0, funder: recorded.authority, environment: 'sandbox' });
  assert.equal(funding.program, PROGRAMS.implementation);
  assert.equal(funding.accounts.factory, recorded.address);
  assert.equal(funding.accounts.policy, recorded.params.policy);
  assert.equal(funding.accounts.verifierConfig, '4WeKNeWCoUGefw24WSGYkm4Va7jNw4VHC1vRu9fAE2GR');
  // solana-anchor/deployments/pvium.vault.v1.sandbox.devnet.json; the vault PDA computed with web3.js.
  const SANDBOX_FACTORY = 'APiYg1LiaY3Ue3Pr8XHZGoVLYTStzmmkSkepWZ6ey9n8';
  const SANDBOX_VAULT = 'AeSkWRjxmujeAfpyCd8ji7S15emvZRfNyUUXZp5e4Sb5';
  assert.equal(p2idAddress({ identityType: IdentityType.Email, identityValue: 'test-9988@privy.io', environment: 'sandbox' }), SANDBOX_VAULT);
  assert.equal(p2idAddressForHash(EMAIL_COMMITMENT, { environment: 'sandbox' }), SANDBOX_VAULT);
  assert.equal(p2idAddressForHash(EMAIL_COMMITMENT, { ...SB, factory: SANDBOX_FACTORY }), SANDBOX_VAULT);
  assert.throws(() => p2idAddressForHash(EMAIL_COMMITMENT, { environment: 'devnet' as never }), /unknown environment/);
});

test('the scheme records the production stack deployed on mainnet, with its own program ids', () => {
  // solana-anchor/deployments/pvium.vault.v1.production.mainnet.json; PDAs computed with web3.js.
  const PROD = { router: '9GFEghsmtnbZ1eoKCHgjLKdg7jvh36L44MtY4Epj7g84', policy: '3sxHpa5bnZpTajnbaqwUM2VN2K3wzEC9cSyqKjQ7SNmy', implementation: 'Cp9tjetuYt9yJokxjBUWXtMDwPXQNmCnyaqWVn22BZ4p' };
  const PROD_VERIFIER = 'CfQ2XeoVHLdTZb8HLewMmrrNKq4wXnZVw1A6WpWCj66W';
  const PROD_FACTORY = 'Gx9cWcEvFPLwEcyrxDVyVMdih9hF8C8Vi4AVEnVknaWs';
  assert.deepEqual(solanaPrograms(), PROD);
  assert.deepEqual(solanaPrograms({ environment: 'production' }), PROD);
  assert.notDeepEqual(solanaPrograms({ environment: 'sandbox' }), PROD);
  const recorded = solanaFactory({ environment: 'production' })!;
  assert.equal(recorded.address, PROD_FACTORY);
  assert.equal(recorded.authority, 'F2LmJLAtqYvp1aJHKtX7MpcVb8oy4tngY1RHaBJQXEKq');
  assert.equal(recorded.paramsHash, '0xd56ad93b5665c7ad93a96cb899073691627710e11dafe7f56699a727182ed90b');
  assert.equal(factoryAddress({ authority: recorded.authority, params: recorded.params }).address, PROD_FACTORY);
  assert.equal(policyAddress({ authority: recorded.authority, feeBps: recorded.policyFeeBps }), 'HrZfaLuRQ8tm9iTcgvMCv8cNJRPdrXQmGy1oXASAiVzQ');
  assert.equal(verifierConfigAddress(PROD_VERIFIER), '3By4xH2tk7pWPJxFrbgZ4YU8wJ9X9hUPFgEAcfyxCu5h');
  assert.equal(implAuthorityAddress(), 'CPsfKACWk2VaLUyqxqvwtuR1ybCy3qwzCYmq1AN9Zqu3');
  assert.deepEqual(p2idFundingVerifier(), {
    circuitVersion: 2,
    verifier: { program: PROD_VERIFIER, zkVerifier: 'FUCV8fRbhiXF9XVp69FuFExiFK1xEZuv7xvfgW4sA7hp', vkHash: '0x1c1d8c941d907f88cf7f728d6a54e9aeb3c2a1fd818c1a9c04b9cf9f73595677' },
  });
  // The same identity has a different vault on each stack.
  assert.equal(p2idAddressForHash(EMAIL_COMMITMENT), 'Hoz4critBWNAyf5TXj8Ds9UjTwsDw7v5n1PL8ZzZU7Qp');
  assert.equal(p2idAddressForHash(EMAIL_COMMITMENT, { environment: 'production' }), 'Hoz4critBWNAyf5TXj8Ds9UjTwsDw7v5n1PL8ZzZU7Qp');
  assert.notEqual(p2idAddressForHash(EMAIL_COMMITMENT, SB), 'Hoz4critBWNAyf5TXj8Ds9UjTwsDw7v5n1PL8ZzZU7Qp');
});

test('factory, policy and verifier config derive from authority and parameters', () => {
  assert.equal(policyAddress({ ...SB, authority: AUTHORITY, feeBps: 0 }), POLICY);
  assert.equal(factoryParamsHash(PARAMS), '0xa4cf31fe3ef287419169ca5cdfdc1e0c933865adb41d6332f91d7b95cfbf315b');
  assert.deepEqual(factoryAddress({ ...SB, authority: AUTHORITY, params: PARAMS }), { address: FACTORY, bump: 253, paramsHash: '0xa4cf31fe3ef287419169ca5cdfdc1e0c933865adb41d6332f91d7b95cfbf315b' });
  assert.equal(verifierConfigAddress(VERIFIER, { ...SB, factory: FACTORY }), '2wHz7n996B4YAMBFNhqexvNgc1fymorK4hR2mmfEeYvw');
  assert.equal(implAuthorityAddress(SB), '2S4viRtcMdRggL1m93htCVTUTFbMgMbWxu5wNNKLaZmb');
  assert.equal(policyMintAddress(POLICY, USDC, SB), 'E2fznuXTgBjmtgNvpQN1PppW5u4ZXRRXQkZMMDymM1Sz');
  // The parameter hash covers every field: a different window moves the factory.
  assert.notEqual(factoryAddress({ ...SB, authority: AUTHORITY, params: { ...PARAMS, maxRefundWindow: 31536001 } }).address, FACTORY);
});

test('vaults, deposits and token accounts derive from the identity commitment', () => {
  assert.equal(p2idAddress({ ...SB, identityType: 'email', identityValue: 'Test-9988@privy.io', factory: FACTORY }), VAULT);
  assert.equal(p2idAddressForHash(EMAIL_COMMITMENT, { ...SB, factory: FACTORY }), VAULT);
  assert.equal(depositAddress(VAULT, 7, SB), 'A425iAiB4Ggr6nZDtemALUDu7xYxUWfSA4JW8eMXPvD6');
  assert.equal(depositAddress(VAULT, 7n, SB), 'A425iAiB4Ggr6nZDtemALUDu7xYxUWfSA4JW8eMXPvD6');
  assert.equal(vaultMintAddress(VAULT, USDC, SB), '2yFANbksVhtkt3E7P4ywqNWyJnJvVNDD1Yy6mGZSghcv');
  assert.equal(associatedTokenAddress(VAULT, USDC), 'JB2avmVsGxCvUevwP6jpXzsPAFep6MAQ8PsUxWvvJRcE');
  assert.equal(associatedTokenAddress(VAULT, USDC, TOKEN_2022_PROGRAM_ID), 'Eb9yyCosuFXJG95gk4L8AyT3Z4B62cZFMZquFVEMN7tj');
});

test('fundAccounts names every account fund_sol and fund_token take', () => {
  const funder = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const sol = fundAccounts({ ...SB, identityHash: EMAIL_COMMITMENT, depositId: 7, funder, factory: FACTORY, policy: POLICY, verifierProgram: VERIFIER });
  assert.equal(sol.program, PROGRAMS.implementation);
  assert.deepEqual(sol.accounts, {
    factory: FACTORY, verifierConfig: '2wHz7n996B4YAMBFNhqexvNgc1fymorK4hR2mmfEeYvw', vault: VAULT, deposit: 'A425iAiB4Ggr6nZDtemALUDu7xYxUWfSA4JW8eMXPvD6',
    policy: POLICY, policyProgram: PROGRAMS.policy, funder, implAuthority: '2S4viRtcMdRggL1m93htCVTUTFbMgMbWxu5wNNKLaZmb',
    routerProgram: PROGRAMS.router, systemProgram: SYSTEM_PROGRAM_ID,
  });
  const token = fundAccounts({ ...SB, identityHash: EMAIL_COMMITMENT, depositId: 7, funder, factory: FACTORY, policy: POLICY, verifierProgram: VERIFIER, mint: USDC });
  assert.equal(token.accounts.vaultTokenAccount, 'JB2avmVsGxCvUevwP6jpXzsPAFep6MAQ8PsUxWvvJRcE');
  assert.equal(token.accounts.vaultMint, '2yFANbksVhtkt3E7P4ywqNWyJnJvVNDD1Yy6mGZSghcv');
  assert.equal(Object.keys(token.accounts).length, 16);
  assert.throws(() => fundAccounts({ ...SB, identityHash: EMAIL_COMMITMENT, depositId: 0, funder, factory: FACTORY, verifierProgram: VERIFIER }), /pass `policy`/);
  // Without `verifierProgram`, funding goes under the environment's recorded verifier.
  assert.equal(fundAccounts({ ...SB, identityHash: EMAIL_COMMITMENT, depositId: 0, funder, factory: FACTORY, policy: POLICY }).accounts.verifierConfig, verifierConfigAddress(VERIFIER, { ...SB, factory: FACTORY }));
  assert.equal(fundAccounts({ identityHash: EMAIL_COMMITMENT, depositId: 0, funder, factory: FACTORY, policy: POLICY }).accounts.verifierConfig, verifierConfigAddress('CfQ2XeoVHLdTZb8HLewMmrrNKq4wXnZVw1A6WpWCj66W', { factory: FACTORY }));
});

test('signed messages lay out as the router reads them', () => {
  const commitment = '0x' + 'ab'.repeat(32) as `0x${string}`;
  const m = constraintMessage({ factory: FACTORY, commitment });
  assert.equal(m.length, 22 + 32 + 32);
  assert.equal(Buffer.from(m.subarray(0, 22)).toString(), 'p2id.constraint.sol.v1');
  assert.deepEqual(m.subarray(22, 54), fromBase58(FACTORY));
  const a = alphaApprovalMessage({ factory: FACTORY, vault: VAULT, verifier: VERIFIER, destination: AUTHORITY, iat: 1789240094, action: 2, subject: 'A425iAiB4Ggr6nZDtemALUDu7xYxUWfSA4JW8eMXPvD6', epoch: 3, deadline: 1789243694 });
  assert.equal(a.length, 17 + 8 + 32);
  assert.equal(Buffer.from(a.subarray(0, 17)).toString(), 'p2id.alpha.sol.v1');
  assert.equal(Buffer.from(a.subarray(17, 25)).readBigInt64LE(), 1789243694n);
  // Alpha approvals bind the subject: a different deposit is a different message.
  assert.notDeepEqual(a, alphaApprovalMessage({ factory: FACTORY, vault: VAULT, verifier: VERIFIER, destination: AUTHORITY, iat: 1789240094, action: 2, epoch: 3, deadline: 1789243694 }));
});
