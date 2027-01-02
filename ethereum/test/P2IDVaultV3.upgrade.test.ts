import { expect } from 'chai';
import { ethers } from 'hardhat';
import { time } from '@nomicfoundation/hardhat-network-helpers';
import { join } from 'path';
import { readContract, compareLayouts, validateImplementation, Layout } from '../scripts/lib/storageLayout';
import { readFileSync } from 'fs';

const NS = ethers.id('pvium.vault.v1');
const ID = ethers.id('existing-user');
const ID_NEW = ethers.id('new-user');
const DAY = 86400;
const Z = ethers.ZeroHash;
const NATIVE = ethers.ZeroAddress;
/** PviumP2IdVaultFactory.DEFAULT_VERIFIER_DELAY: the released factory, the one behind every production vault. */
const NOTICE = 14 * DAY;

/**
 * The second live vault change. P2IDVaultV2 is released (deployed and proposed on every production
 * chain) and is not edited; P2IDVaultV3 is V2 plus one event, FundedWithRefunder, emitted next to
 * Funded when fundWithRefunder names a non-zero refunder, so an indexer reading vault logs learns
 * who may refund. Same storage, same functions. The release path: V2 is registered first (the
 * factory holds one proposal at a time), then V3 is proposed, waits out the notice and becomes the
 * default; V2 vaults move to V3 with an owner upgrade and keep their refunders.
 */
describe('P2IDVaultV3 release: the FundedWithRefunder event, after V2', function () {
  let deployer: any, payer: any, ownerWallet: any, refunder: any, attester: any;
  let idv: any, V: string, K: string, policy: any, factory: any, token: any, T: string;
  let v2Code: string, v3Code: string, V2: string, V3: string;

  const proofFor = (wallet: string, iat: number, id = ID) =>
    ethers.AbiCoder.defaultAbiCoder().encode(['address', 'bytes32', 'uint64'], [wallet, id, iat]);

  beforeEach(async () => {
    [deployer, payer, ownerWallet, refunder, attester] = await ethers.getSigners();
    idv = await ethers.deployContract('MockIdentityVerifier');
    V = await idv.getAddress(); K = await idv.vkHash();
    policy = await ethers.deployContract('MockFeePolicy');
    await policy.allow(V, true);
    factory = await ethers.deployContract('PviumP2IdVaultFactory', [deployer.address, NS, await policy.getAddress(), V, 7 * DAY, DAY, 30 * DAY, attester.address]);
    await factory.setAlpha(K, false);
    token = await ethers.deployContract('MockERC20'); T = await token.getAddress();
    const code = async (name: string) =>
      (await (await ethers.getContractFactory(name)).getDeployTransaction(await factory.getAddress())).data;
    v2Code = await code('P2IDVaultV2');
    v3Code = await code('P2IDVaultV3');
    V2 = await factory.implementationFor(ethers.keccak256(v2Code));
    V3 = await factory.implementationFor(ethers.keccak256(v3Code));
  });

  async function release(creationCode: string) {
    await factory.deployVaultImplementation(creationCode, true);
    await time.increase(NOTICE + 1);
    await factory.registerImplementation();
  }
  async function mintAndApprove(to: any, spender: string, amount: bigint) {
    await token.mint(to.address, amount);
    await token.connect(to).approve(spender, amount);
  }
  async function vaultAt(id: string) {
    await factory.deploy(id);
    const address = await factory.vaultFor(id);
    return { vault: await ethers.getContractAt('P2IDVaultV3', address), proxy: await ethers.getContractAt('PviumP2IDVaultProxy', address) };
  }

  it('V3 is V2 plus one event: identical storage, identical functions, a different address', async () => {
    const root = join(__dirname, '..');
    const slots = (name: string) => readContract(root, name).layout.storage.map((v) => [v.label, v.slot, v.offset]); // types: compareLayouts below
    expect(slots('P2IDVaultV3')).to.deep.equal(slots('P2IDVaultV2'));
    const snapshot: Layout = JSON.parse(readFileSync(join(root, 'storage', 'P2IDVault.layout.json'), 'utf8'));
    const errors = (f: { level: string }[]) => f.filter((x) => x.level === 'error');
    const v3 = readContract(root, 'P2IDVaultV3');
    expect(errors(validateImplementation(snapshot, v3))).to.deep.equal([]);
    expect(errors(compareLayouts(readContract(root, 'P2IDVaultV2').layout, v3.layout))).to.deep.equal([]);

    const i2 = (await ethers.getContractFactory('P2IDVaultV2')).interface;
    const i3 = (await ethers.getContractFactory('P2IDVaultV3')).interface;
    const fns = (i: any) => i.fragments.filter((f: any) => f.type === 'function').map((f: any) => f.format('full')).sort();
    const events = (i: any) => i.fragments.filter((f: any) => f.type === 'event').map((f: any) => f.format('full')).sort();
    expect(fns(i3)).to.deep.equal(fns(i2));
    expect(events(i3).filter((e: string) => !events(i2).includes(e))).to.deep.equal([
      'event FundedWithRefunder(uint256 indexed depositId, address indexed refundAddress)',
    ]);
    expect(events(i2).filter((e: string) => !events(i3).includes(e))).to.deep.equal([]);
    expect(V3).to.not.equal(V2);
  });

  it('V3 waits for V2: it cannot be proposed while V2 is pending, and becomes the default after its own notice', async () => {
    await factory.deployVaultImplementation(v2Code, true);
    await expect(factory.deployVaultImplementation(v3Code, true)).to.be.revertedWithCustomError(factory, 'ImplementationProposalPending');
    await time.increase(NOTICE + 1);
    await factory.registerImplementation();
    expect(await factory.baseImplementation()).to.equal(V2);

    await expect(factory.deployVaultImplementation(v3Code, true))
      .to.emit(factory, 'ImplementationDeployed').withArgs(V3, ethers.keccak256(v3Code));
    await expect(factory.registerImplementation()).to.be.revertedWithCustomError(factory, 'TimelockNotElapsed');
    await time.increase(NOTICE + 1);
    await expect(factory.registerImplementation()).to.emit(factory, 'DefaultImplementationActivated').withArgs(V3);
    expect(await factory.baseImplementation()).to.equal(V3);
    expect(await factory.isRegisteredImplementation(V2)).to.equal(true);

    const impl = await ethers.getContractAt('P2IDVaultV3', V3);
    expect(await impl.factory()).to.equal(await factory.getAddress());
    expect(await impl.p2idVersion()).to.equal('p2id.vault.v1');
    expect(await impl.supportsAlphaGuard()).to.equal(true);
  });

  it('a V3 vault emits FundedWithRefunder only when a non-zero refunder is recorded', async () => {
    await release(v2Code);
    await release(v3Code);
    const { vault, proxy } = await vaultAt(ID_NEW);
    expect(await proxy.implementation()).to.equal(V3);

    await mintAndApprove(payer, vault.target, 100n);
    await expect(vault.connect(payer).fundWithRefunder(V, T, 50n, Z, DAY, refunder.address, Z))
      .to.emit(vault, 'Funded').withArgs(0, payer.address, T, 50n, V, Z, DAY, 0, Z)
      .and.to.emit(vault, 'FundedWithRefunder').withArgs(0, refunder.address);
    await expect(vault.connect(payer).fundWithRefunder(V, NATIVE, 7n, Z, DAY, refunder.address, Z, { value: 7n }))
      .to.emit(vault, 'FundedWithRefunder').withArgs(1, refunder.address);
    await expect(vault.connect(payer).fund(T, 20n, Z, DAY, Z)).to.not.emit(vault, 'FundedWithRefunder');
    await expect(vault.connect(payer).fundWithRefunder(V, T, 30n, Z, DAY, ethers.ZeroAddress, Z))
      .to.not.emit(vault, 'FundedWithRefunder');
    await mintAndApprove(payer, factory.target, 10n);
    await expect(factory.connect(payer).fund(ID_NEW, T, 10n, Z, DAY, Z)).to.not.emit(vault, 'FundedWithRefunder');
    expect(await Promise.all([0, 1, 2, 3, 4].map((i) => vault.depositRefunder(i))))
      .to.deep.equal([refunder.address, refunder.address, ethers.ZeroAddress, ethers.ZeroAddress, ethers.ZeroAddress]);

    // the named refunder alone recovers the deposit, as on V2
    await time.increase(DAY + 1);
    await expect(vault.connect(payer).refund(0)).to.be.revertedWithCustomError(vault, 'NotFunderOrRefunder');
    await expect(vault.connect(refunder).refund(0)).to.emit(vault, 'Refunded').withArgs(0, refunder.address, T, 50n);
  });

  it('a V2 vault keeps its refunders when its owner moves it to V3, and only then emits the event', async () => {
    await release(v2Code);
    const { vault, proxy } = await vaultAt(ID);
    expect(await proxy.implementation()).to.equal(V2);
    await mintAndApprove(payer, vault.target, 100n);
    await expect(vault.connect(payer).fundWithRefunder(V, T, 40n, Z, DAY, refunder.address, Z))
      .to.not.emit(vault, 'FundedWithRefunder'); // V2 code: no event
    await vault.refreshProof(V, proofFor(ownerWallet.address, 2000));

    await release(v3Code);
    expect(await proxy.implementation()).to.equal(V2); // a release moves no existing vault
    await expect(proxy.connect(ownerWallet).upgradeTo(ID, V3, proofFor(ownerWallet.address, 2000)))
      .to.emit(proxy, 'Upgraded').withArgs(V3);
    expect(await factory.vaultFor(ID)).to.equal(vault.target);
    expect(await vault.depositRefunder(0)).to.equal(refunder.address);
    expect(await vault.owner(V)).to.equal(ownerWallet.address);

    await expect(vault.connect(payer).fundWithRefunder(V, T, 60n, Z, DAY, refunder.address, Z))
      .to.emit(vault, 'FundedWithRefunder').withArgs(1, refunder.address);
    await time.increase(DAY + 1);
    await expect(vault.connect(refunder).refund(0)).to.emit(vault, 'Refunded').withArgs(0, refunder.address, T, 40n);
  });
});
