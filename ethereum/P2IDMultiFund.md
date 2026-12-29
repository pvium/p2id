# P2IDMultiFund

Deploy `P2IDMultiFund(factory)` for a trusted P2ID factory. The contract has no admin,
fees, or token/native sweep function. It is additive; existing factory and vault code is unchanged.

Call `multiFund(Payment[])` with 1–100 entries. Each entry supplies `identityHash`,
`expectedVault`, `verifier` (zero selects the live default), `token` (zero for native),
`amount`, `constraint`, `refundWindow` (seconds), `ref`, and `refundAddress`.
The refund address must be nonzero and cannot be the multifund contract itself.
Approve this contract for each ERC-20 total and attach exactly the native total.
Different tokens, verifiers, windows, and vault versions may share a transaction.
Failure of any entry reverts the entire transaction. Large lists can be split by callers.

The contract checks `expectedVault` against its immutable factory and deploys the
vault if needed. The proxy address stays the same across implementation upgrades.
After deployment, one bounded static call to `depositRefunder(0)` detects the V2
capability: V1 reverts, V2 returns an ABI word. No caller version flag is required.
The version string is deliberately not used (both implementations report V1).
A failed V2 funding operation reverts the batch; it never falls back to V1 funding.

- V1: multifund is the funder. `recoveries(vault, depositId)` records the designated
  refund address and token. Anyone can trigger `refund(vault, depositId)` after eligibility;
  only that address receives the recovery. A failed forward reverts the vault refund
  and retains the recovery record. Claimed deposits cannot be refunded.
- V2: multifund remains the funder, while `fundWithRefunder` names the supplied `refundAddress`
  as refunder. That address calls the vault's `refund` directly. Contract refund recipients must
  themselves be able to invoke that method.

`PaymentFunded` supplies payer, vault, deposit ID, token, amount, reference, detected mode and refund address
for indexing. A reference is not a unique batch ID or replay guard: repeated funding
creates new deposits. Original vault funding/refund events remain authoritative.

The adapter does not verify Merkle proofs or normalize/hash identity strings. The
calling funding flow must verify the committed batch and derive identities before
submission. It does not add or sign a P2ID metadata flag.

Incoming transfer-tax tokens are rejected; use conventional, non-rebasing ERC-20s.
Approvals to each vault are exact and cleared after funding. No rescue authority is
provided for unsolicited transfers; these are not included in refunds.

Run `yarn hardhat test test/P2IDMultiFund.test.ts` for funding/refund and adversarial
coverage against real V1/V2 implementations. This contract is not deployed by the
existing release scripts and requires review before production deployment.
