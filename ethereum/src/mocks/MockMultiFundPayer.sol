// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;
import {P2IDMultiFund} from "../P2IDMultiFund.sol";

contract MockMultiFundPayer {
    P2IDMultiFund public immutable multi;
    address public vault;
    bool public rejectRefund;
    bool public reentrySucceeded;
    constructor(address payable multi_) { multi = P2IDMultiFund(multi_); }
    function pay(P2IDMultiFund.Payment[] calldata payments) external payable {
        vault = payments[0].expectedVault;
        multi.multiFund{value: msg.value}(payments);
    }
    function setReject(bool reject_) external { rejectRefund = reject_; }
    /// @dev Standalone cold-call benchmark; funding normally has already warmed the vault.
    function detectionGas(address target) external view returns (uint256 used, bool supported) {
        uint256 beforeGas = gasleft();
        (bool ok, bytes memory result) = target.staticcall{gas: 30_000}(
            abi.encodeWithSignature("depositRefunder(uint256)", 0)
        );
        used = beforeGas - gasleft();
        supported = ok && result.length == 32;
    }
    receive() external payable {
        require(!rejectRefund, "reject refund");
        (reentrySucceeded,) = address(multi).call(abi.encodeCall(multi.refund, (vault, 0)));
    }
}
