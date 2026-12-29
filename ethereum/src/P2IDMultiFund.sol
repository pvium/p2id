// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IP2IdVaultFactory} from "./interfaces/IP2IdVaultFactory.sol";
import {IP2IDVault} from "./interfaces/IP2IDVault.sol";
import {IP2IDVaultV2} from "./interfaces/IP2IDVaultV2.sol";

interface IMultiFundToken {
    function balanceOf(address account) external view returns (uint256);
}

/// @title P2IDMultiFund
/// @notice Atomic native/ERC-20 P2ID funding. Deploy once per trusted factory.
/// @dev No owner or sweep authority. V1 recoveries always go to their designated refund address.
///      V2 capability is detected on the deployed vault before selecting the funding method.
///      Identity normalization and batch/Merkle verification remain the caller's responsibility;
///      expectedVault binds every supplied identity hash to the factory-derived destination.
contract P2IDMultiFund {
    struct Payment {
        bytes32 identityHash;
        address expectedVault;
        address verifier; // zero selects the factory's current default
        address token; // zero = native coin
        uint256 amount;
        bytes32 constraint;
        uint64 refundWindow;
        bytes32 ref;
        address refundAddress; // explicit beneficiary, independent of msg.sender
    }
    struct Recovery { address refundAddress; address token; }

    IP2IdVaultFactory public immutable factory;
    uint256 public constant MAX_PAYMENTS = 100;
    mapping(address => mapping(uint256 => Recovery)) public recoveries;
    uint256 private lock = 1;

    error InvalidFactory();
    error InvalidBatch();
    error InvalidValue();
    error InvalidRefundAddress();
    error VaultMismatch();
    error TokenCallFailed();
    error UnsupportedTransferToken();
    error TransferFailed();
    error UnknownRecovery();
    error Reentrancy();

    event PaymentFunded(address indexed payer, address indexed vault, uint256 indexed depositId,
        address token, uint256 amount, bytes32 ref, bool useV2, address refundAddress);
    event Refunded(address indexed refundAddress, address indexed vault, uint256 indexed depositId,
        address token, uint256 amount);

    constructor(address factory_) {
        if (factory_.code.length == 0) revert InvalidFactory();
        factory = IP2IdVaultFactory(factory_);
    }
    modifier nonReentrant() {
        if (lock != 1) revert Reentrancy();
        lock = 2;
        _;
        lock = 1;
    }
    receive() external payable {}

    /// @notice Approve this contract for each ERC-20 total. Native value must equal its total.
    /// @dev A ref is an application reference, not a replay/idempotency guard.
    function multiFund(Payment[] calldata payments) external payable nonReentrant {
        if (payments.length == 0 || payments.length > MAX_PAYMENTS) revert InvalidBatch();
        uint256 nativeTotal;
        for (uint256 i; i < payments.length; ++i) {
            if (payments[i].refundAddress == address(0) || payments[i].refundAddress == address(this)) revert InvalidRefundAddress();
            if (payments[i].amount == 0) revert InvalidBatch();
            if (payments[i].token == address(0)) nativeTotal += payments[i].amount;
        }
        if (msg.value != nativeTotal) revert InvalidValue();
        for (uint256 i; i < payments.length; ++i) _fund(payments[i]);
    }

    function _fund(Payment calldata p) private {
        address vault = factory.vaultFor(p.identityHash);
        if (vault != p.expectedVault) revert VaultMismatch();
        if (factory.deploy(p.identityHash) != vault) revert VaultMismatch();
        address verifier = p.verifier == address(0) ? factory.defaultVerifier() : p.verifier;
        if (p.token != address(0)) {
            uint256 beforeBalance = IMultiFundToken(p.token).balanceOf(address(this));
            _tokenCall(p.token, abi.encodeWithSignature("transferFrom(address,address,uint256)", msg.sender, address(this), p.amount));
            if (IMultiFundToken(p.token).balanceOf(address(this)) != beforeBalance + p.amount) revert UnsupportedTransferToken();
            _tokenCall(p.token, abi.encodeWithSignature("approve(address,uint256)", vault, 0));
            _tokenCall(p.token, abi.encodeWithSignature("approve(address,uint256)", vault, p.amount));
        }
        uint256 value = p.token == address(0) ? p.amount : 0;
        uint256 depositId;
        bool useV2 = _supportsRefunder(vault);
        if (useV2) {
            depositId = IP2IDVaultV2(vault).fundWithRefunder{value: value}(
                verifier, p.token, p.amount, p.constraint, p.refundWindow, p.refundAddress, p.ref);
        } else {
            depositId = IP2IDVault(vault).fundWith{value: value}(
                verifier, p.token, p.amount, p.constraint, p.refundWindow, p.ref);
            recoveries[vault][depositId] = Recovery(p.refundAddress, p.token);
        }
        if (p.token != address(0)) _tokenCall(p.token, abi.encodeWithSignature("approve(address,uint256)", vault, 0));
        emit PaymentFunded(msg.sender, vault, depositId, p.token, p.amount, p.ref, useV2, p.refundAddress);
    }

    /// @notice Anyone may trigger a V1 recovery; only the designated refund address receives it.
    /// @dev Vault enforces the refund window and unclaimed status. Reverts restore accounting.
    ///      V2 deposits are refunded directly by the designated refunder on the vault.
    function refund(address vault, uint256 depositId) external nonReentrant {
        Recovery memory recovery = recoveries[vault][depositId];
        if (recovery.refundAddress == address(0)) revert UnknownRecovery();
        delete recoveries[vault][depositId];
        uint256 beforeBalance = _balance(recovery.token);
        IP2IDVault(vault).refund(depositId);
        uint256 amount = _balance(recovery.token) - beforeBalance;
        if (recovery.token == address(0)) {
            (bool ok,) = recovery.refundAddress.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            _tokenCall(recovery.token, abi.encodeWithSignature("transfer(address,uint256)", recovery.refundAddress, amount));
        }
        emit Refunded(recovery.refundAddress, vault, depositId, recovery.token, amount);
    }
    /// @dev V1 has no fallback for this selector and reverts; V2 returns one ABI word.
    ///      Probe only a view, never retry a failed funding call under different semantics.
    function _supportsRefunder(address vault) private view returns (bool) {
        (bool ok, bytes memory result) = vault.staticcall{gas: 30_000}(
            abi.encodeCall(IP2IDVaultV2.depositRefunder, (0))
        );
        return ok && result.length == 32;
    }
    function _balance(address token) private view returns (uint256) {
        return token == address(0) ? address(this).balance : IMultiFundToken(token).balanceOf(address(this));
    }
    function _tokenCall(address token, bytes memory data) private {
        (bool ok, bytes memory result) = token.call(data);
        if (!ok || token.code.length == 0 || (result.length != 0 && !abi.decode(result, (bool)))) revert TokenCallFailed();
    }
}
