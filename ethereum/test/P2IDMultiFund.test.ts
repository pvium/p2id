import { expect } from 'chai';
import { ethers } from 'hardhat';
import { time, loadFixture } from '@nomicfoundation/hardhat-network-helpers';

const DAY = 86400;
const Z = ethers.ZeroAddress;
const H = ethers.ZeroHash;
async function fixture() {
  const [admin, payer, stranger] = await ethers.getSigners();
  const verifier = await ethers.deployContract('MockNoConstraintVerifier');
  const V = await verifier.getAddress();
  const policy = await ethers.deployContract('PviumP2IDPolicy', [admin.address, [V]]);
  const factory = await ethers.deployContract('PviumP2IdVaultFactory', [
    admin.address, ethers.id('pvium.vault.v1'), await policy.getAddress(), V,
    7 * DAY, DAY, 30 * DAY, Z,
  ]);
  await factory.setAlpha(await verifier.vkHash(), false);
  const multi = await ethers.deployContract('P2IDMultiFund', [await factory.getAddress()]);
  const token = await ethers.deployContract('MockERC20');
  const T = await token.getAddress();
  await token.mint(payer.address, 10000n);
  await token.connect(payer).approve(await multi.getAddress(), 10000n);
  async function payment(name: string, token = Z, refundAddress = payer.address) {
    const identityHash = ethers.id(name);
    return { identityHash, expectedVault: await factory.vaultFor(identityHash), verifier: Z,
      token, amount: 100n, constraint: H, refundWindow: DAY, ref: ethers.id('campaign'), refundAddress };
  }
  async function releaseV2() {
    const code = (await (await ethers.getContractFactory('P2IDVaultV2')).getDeployTransaction(await factory.getAddress())).data;
    await factory.deployVaultImplementation(code, true);
    await time.increase(14 * DAY + 1);
    await factory.registerImplementation();
  }
  return { payer, stranger, factory, multi, token, T, V, payment, releaseV2 };
}

describe('P2IDMultiFund', function () {
  it('atomically funds mixed V1 native and ERC-20 identities, preserving refs and clearing allowances', async () => {
    const { payer, multi, token, T, payment } = await loadFixture(fixture);
    const a = await payment('alice'), b = await payment('bob', T);
    await expect(multi.connect(payer).multiFund([a, b], { value: 100n }))
      .to.emit(multi, 'PaymentFunded').withArgs(payer.address, b.expectedVault, 0, T, 100n, b.ref, false, payer.address);
    expect(await ethers.provider.getBalance(a.expectedVault)).to.equal(100n);
    expect(await token.balanceOf(b.expectedVault)).to.equal(100n);
    expect(await token.allowance(await multi.getAddress(), b.expectedVault)).to.equal(0n);
    const vault = await ethers.getContractAt('P2IDVault', b.expectedVault);
    expect((await vault.deposits(0)).funder).to.equal(await multi.getAddress());
    expect((await multi.recoveries(b.expectedVault, 0)).refundAddress).to.equal(payer.address);
  });

  it('routes V1 native and token refunds to the payer even when triggered by a stranger', async () => {
    const { payer, stranger, multi, token, T, payment } = await loadFixture(fixture);
    const a = await payment('alice'), b = await payment('bob', T);
    await multi.connect(payer).multiFund([a, b], { value: 100n });
    await expect(multi.connect(stranger).refund(a.expectedVault, 0)).to.be.reverted;
    expect((await multi.recoveries(a.expectedVault, 0)).refundAddress).to.equal(payer.address);
    await time.increase(DAY + 1);
    await expect(() => multi.connect(stranger).refund(a.expectedVault, 0))
      .to.changeEtherBalances([payer, multi], [100n, 0n]);
    await expect(() => multi.connect(stranger).refund(b.expectedVault, 0))
      .to.changeTokenBalances(token, [payer, multi], [100n, 0n]);
    await expect(multi.refund(a.expectedVault, 0)).to.be.revertedWithCustomError(multi, 'UnknownRecovery');
  });

  it('V2 names the payer as refunder for both assets, with direct vault recovery', async () => {
    const { payer, stranger, multi, token, T, payment, releaseV2 } = await loadFixture(fixture);
    await releaseV2();
    const a = await payment('alice'), b = await payment('bob', T);
    await multi.connect(payer).multiFund([a, b], { value: 100n });
    for (const p of [a, b]) {
      const vault = await ethers.getContractAt('P2IDVaultV2', p.expectedVault);
      expect(await vault.depositRefunder(0)).to.equal(payer.address);
      expect((await multi.recoveries(p.expectedVault, 0)).refundAddress).to.equal(Z);
      await expect(vault.connect(stranger).refund(0)).to.be.reverted;
    }
    await time.increase(DAY + 1);
    const av = await ethers.getContractAt('P2IDVaultV2', a.expectedVault);
    const bv = await ethers.getContractAt('P2IDVaultV2', b.expectedVault);
    await expect(() => av.connect(payer).refund(0)).to.changeEtherBalance(payer, 100n);
    await expect(() => bv.connect(payer).refund(0)).to.changeTokenBalance(token, payer, 100n);
  });

  it('supports V1 and V2 vaults together under the same factory', async () => {
    const { payer, factory, multi, payment, releaseV2 } = await loadFixture(fixture);
    const a = await payment('old'); await factory.deploy(a.identityHash);
    await releaseV2(); const b = await payment('new');
    await multi.connect(payer).multiFund([a, b], { value: 200n });
    expect(await ethers.provider.getBalance(a.expectedVault)).to.equal(100n);
    expect(await ethers.provider.getBalance(b.expectedVault)).to.equal(100n);
  });

  it('rejects mismatched destinations and rolls back earlier funding', async () => {
    const { payer, multi, token, T, payment, factory } = await loadFixture(fixture);
    const a = await payment('alice', T), b = await payment('bob');
    b.expectedVault = payer.address;
    await expect(multi.connect(payer).multiFund([a, b], { value: 100n }))
      .to.be.revertedWithCustomError(multi, 'VaultMismatch');
    expect(await factory.isDeployed(a.identityHash)).to.equal(false);
    expect(await token.balanceOf(payer.address)).to.equal(10000n);
  });

  it('rejects empty, oversized, zero-amount, and incorrectly valued batches', async () => {
    const { payer, multi, payment } = await loadFixture(fixture);
    const p = await payment('alice');
    await expect(multi.multiFund([])).to.be.revertedWithCustomError(multi, 'InvalidBatch');
    await expect(multi.multiFund(Array(101).fill(p))).to.be.revertedWithCustomError(multi, 'InvalidBatch');
    await expect(multi.multiFund([{ ...p, amount: 0 }])).to.be.revertedWithCustomError(multi, 'InvalidBatch');
    for (const value of [0n, 99n, 101n]) {
      await expect(multi.connect(payer).multiFund([p], { value })).to.be.revertedWithCustomError(multi, 'InvalidValue');
    }
  });

  it('does not sweep donated funds into V1 refunds', async () => {
    const { payer, stranger, multi, payment } = await loadFixture(fixture);
    const p = await payment('alice');
    await multi.connect(payer).multiFund([p], { value: 100n });
    await stranger.sendTransaction({ to: await multi.getAddress(), value: 77n });
    await time.increase(DAY + 1);
    await expect(() => multi.refund(p.expectedVault, 0)).to.changeEtherBalance(payer, 100n);
    expect(await ethers.provider.getBalance(await multi.getAddress())).to.equal(77n);
  });
  it('keeps recovery ownership separate for two payers funding the same identity', async () => {
    const { payer, stranger, multi, payment } = await loadFixture(fixture);
    const p = await payment('shared');
    await multi.connect(payer).multiFund([p], { value: 100n });
    await multi.connect(stranger).multiFund([{ ...p, refundAddress: stranger.address }], { value: 100n });
    expect((await multi.recoveries(p.expectedVault, 0)).refundAddress).to.equal(payer.address);
    expect((await multi.recoveries(p.expectedVault, 1)).refundAddress).to.equal(stranger.address);
    await time.increase(DAY + 1);
    await expect(() => multi.refund(p.expectedVault, 1)).to.changeEtherBalance(stranger, 100n);
    await expect(() => multi.refund(p.expectedVault, 0)).to.changeEtherBalance(payer, 100n);
  });

  it('cannot refund a claimed V1 deposit', async () => {
    const { payer, stranger, multi, V, payment } = await loadFixture(fixture);
    const p = await payment('claimed');
    await multi.connect(payer).multiFund([p], { value: 100n });
    const vault = await ethers.getContractAt('P2IDVault', p.expectedVault);
    const proof = ethers.AbiCoder.defaultAbiCoder().encode(
      ['address', 'bytes32', 'uint64'], [stranger.address, p.identityHash, 1000],
    );
    await vault.refreshProofAndSweep(V, proof, Z, 0);
    await time.increase(DAY + 1);
    await expect(multi.refund(p.expectedVault, 0)).to.be.reverted;
  });

  it('rejects transfer-tax tokens without spending payer funds', async () => {
    const { payer, multi, payment } = await loadFixture(fixture);
    const token = await ethers.deployContract('MockTaxERC20');
    const p = await payment('tax', await token.getAddress());
    await token.mint(payer.address, 100n);
    await token.connect(payer).approve(await multi.getAddress(), 100n);
    await expect(multi.connect(payer).multiFund([p])).to.be.revertedWithCustomError(multi, 'UnsupportedTransferToken');
    expect(await token.balanceOf(payer.address)).to.equal(100n);
  });

  it('restores recovery on a rejected refund and blocks callback reentrancy', async () => {
    const { multi, payment } = await loadFixture(fixture);
    const payer = await ethers.deployContract('MockMultiFundPayer', [await multi.getAddress()]);
    const p = await payment('contract-payer', Z, await payer.getAddress());
    await payer.pay([p], { value: 100n });
    await time.increase(DAY + 1);
    await payer.setReject(true);
    await expect(multi.refund(p.expectedVault, 0)).to.be.revertedWithCustomError(multi, 'TransferFailed');
    expect((await multi.recoveries(p.expectedVault, 0)).refundAddress).to.equal(await payer.getAddress());
    await payer.setReject(false);
    await expect(() => multi.refund(p.expectedVault, 0)).to.changeEtherBalance(payer, 100n);
    expect(await payer.reentrySucceeded()).to.equal(false);
  });

  for (const v2 of [false, true]) {
    for (const asset of ['native', 'token']) {
      it(`routes ${asset} refunds to an explicit third-party refunder on V${v2 ? 2 : 1}`, async () => {
        const { payer, stranger, multi, token, T, payment, releaseV2 } = await loadFixture(fixture);
        if (v2) await releaseV2();
        const p = await payment('third-party', asset === 'native' ? Z : T, stranger.address);
        await multi.connect(payer).multiFund([p], { value: asset === 'native' ? 100n : 0n });
        await time.increase(DAY + 1);
        const vault = await ethers.getContractAt('P2IDVaultV2', p.expectedVault);
        if (v2) {
          expect(await vault.depositRefunder(0)).to.equal(stranger.address);
          await expect(vault.connect(payer).refund(0)).to.be.reverted;
        }
        const refund = () => v2 ? vault.connect(stranger).refund(0) : multi.connect(payer).refund(p.expectedVault, 0);
        if (asset === 'native') await expect(refund).to.changeEtherBalance(stranger, 100n);
        else await expect(refund).to.changeTokenBalance(token, stranger, 100n);
      });
    }
  }

  it('rejects missing or self-directed refund addresses', async () => {
    const { multi, payment } = await loadFixture(fixture);
    const p = await payment('invalid-refunder');
    for (const refundAddress of [Z, await multi.getAddress()]) {
      await expect(multi.multiFund([{ ...p, refundAddress }], { value: 100n }))
        .to.be.revertedWithCustomError(multi, 'InvalidRefundAddress');
    }
  });

  it('does not fall back to V1 when V2 funding fails', async () => {
    const { payer, multi, payment, releaseV2 } = await loadFixture(fixture);
    await releaseV2(); const p = await payment('bad-window');
    await expect(multi.connect(payer).multiFund([{ ...p, refundWindow: 0 }], { value: 100n })).to.be.reverted;
    expect((await multi.recoveries(p.expectedVault, 0)).refundAddress).to.equal(Z);
  });

  it('measures cold capability detection on both real implementations', async () => {
    const { factory, multi, payment, releaseV2 } = await loadFixture(fixture);
    const meter = await ethers.deployContract('MockMultiFundPayer', [await multi.getAddress()]);
    const a = await payment('gas-v1'); await factory.deploy(a.identityHash);
    await releaseV2(); const b = await payment('gas-v2'); await factory.deploy(b.identityHash);
    const [v1Gas, v1] = await meter.detectionGas(a.expectedVault);
    const [v2Gas, v2] = await meter.detectionGas(b.expectedVault);
    expect(v1).to.equal(false); expect(v2).to.equal(true);
    expect(v1Gas).to.be.lessThan(15000n); expect(v2Gas).to.be.lessThan(15000n);
    console.log(`    Cold capability detection: V1 ${v1Gas} gas, V2 ${v2Gas} gas`);
  });

});
