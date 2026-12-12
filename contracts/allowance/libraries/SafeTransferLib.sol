// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SafeTransferLib
/// @notice Safe ERC-20 transferFrom helpers supporting non-standard tokens.
library SafeTransferLib {
    error TransferFromFailed();

    function safeTransferFrom(address token, address from, address to, uint256 amount) internal {
        if (!trySafeTransferFrom(token, from, to, amount)) {
            revert TransferFromFailed();
        }
    }

    /// @notice Attempt ERC-20 transferFrom without reverting the caller if a single token fails.
    function trySafeTransferFrom(address token, address from, address to, uint256 amount)
        internal
        returns (bool)
    {
        (bool success, bytes memory data) =
            token.call(abi.encodeWithSelector(0x23b872dd, from, to, amount));
        return success && (data.length == 0 || abi.decode(data, (bool)));
    }
}
