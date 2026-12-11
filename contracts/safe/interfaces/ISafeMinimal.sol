// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISafeMinimal
/// @notice Minimal Safe{Wallet} interface for module-based ownership handover.
interface ISafeMinimal {
    enum Operation {
        Call,
        DelegateCall
    }

    function getOwners() external view returns (address[] memory);
    function isOwner(address owner) external view returns (bool);
    function execTransactionFromModule(
        address to,
        uint256 value,
        bytes memory data,
        Operation operation
    ) external returns (bool success);
}
