// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IP2IDVaultV2} from "./IP2IDVaultV2.sol";

/// @title IP2IDVaultV3
/// @notice The business interface of the third vault implementation: everything in IP2IDVaultV2,
///         plus an event naming the refunder of a deposit, so an indexer reading the vault's logs
///         learns who may refund without reading depositRefunder() for every deposit. The functions
///         are unchanged from IP2IDVaultV2; a vault on the second implementation behaves the same
///         but does not emit the event.
interface IP2IDVaultV3 is IP2IDVaultV2 {
    /// @notice A refunder was named for a deposit at funding time. Emitted alongside Funded (same
    ///         depositId) only when fundWithRefunder records a non-zero refundAddress; deposits
    ///         without it keep the funder as refunder, as Funded alone implies.
    event FundedWithRefunder(uint256 indexed depositId, address indexed refundAddress);
}
