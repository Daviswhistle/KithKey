// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISafeMinimal} from "./interfaces/ISafeMinimal.sol";

/// @title KithKeySafeContinuity
/// @notice Immutable Safe Guard + Module for non-custodial Safe ownership handover.
///         Every direct Safe transaction automatically refreshes the owner's activity timer.
///         After prolonged inactivity + designated recipient claim + 7-day challenge window,
///         Safe ownership transfers to the recipient and the module disables itself.
contract KithKeySafeContinuity {
    uint64 public constant CHALLENGE_PERIOD = 7 days;
    uint64 public constant MIN_INTERVAL = 1 days;
    uint64 public constant MAX_INTERVAL = 365 days;
    address internal constant SENTINEL_OWNERS = address(0x1);

    address public immutable safe;
    address public recipient;
    uint64 public heartbeatInterval;
    uint64 public lastActivity;
    uint64 public claimFiledAt;
    bool public active;

    event SafePlanUpdated(address indexed recipient, uint64 heartbeatInterval);
    event ActivityRecorded(uint64 timestamp, bool claimCancelled);
    event ClaimFiled(address indexed recipient, uint64 executableAt);
    event SafeHandoverExecuted(address indexed recipient, address indexed executor);
    event SafePlanPaused();

    error OnlySafe();
    error InvalidAddress();
    error InvalidInterval();
    error PlanNotActive();
    error NotRecipient();
    error InactivityNotMet();
    error ClaimAlreadyFiled();
    error ClaimNotFiled();
    error ChallengePeriodActive();
    error SafeModuleCallFailed();

    modifier onlySafe() {
        if (msg.sender != safe) revert OnlySafe();
        _;
    }

    constructor(address safe_, address recipient_, uint64 heartbeatInterval_) {
        if (safe_ == address(0) || recipient_ == address(0) || recipient_ == safe_) {
            revert InvalidAddress();
        }
        if (heartbeatInterval_ < MIN_INTERVAL || heartbeatInterval_ > MAX_INTERVAL) {
            revert InvalidInterval();
        }
        safe = safe_;
        recipient = recipient_;
        heartbeatInterval = heartbeatInterval_;
        lastActivity = uint64(block.timestamp);
        active = true;

        emit SafePlanUpdated(recipient_, heartbeatInterval_);
    }

    /// @notice Update recipient or heartbeat interval via a Safe transaction.
    function updatePlan(address newRecipient, uint64 newInterval) external onlySafe {
        if (newRecipient == address(0) || newRecipient == safe) revert InvalidAddress();
        if (newInterval < MIN_INTERVAL || newInterval > MAX_INTERVAL) revert InvalidInterval();

        recipient = newRecipient;
        heartbeatInterval = newInterval;
        lastActivity = uint64(block.timestamp);
        claimFiledAt = 0;
        active = true;

        emit SafePlanUpdated(newRecipient, newInterval);
    }

    /// @notice Manual check-in from the Safe, cancelling any pending claim.
    function ping() external onlySafe {
        if (!active) revert PlanNotActive();
        _recordActivity();
    }

    /// @notice Pause continuity protection from the Safe.
    function pause() external onlySafe {
        active = false;
        claimFiledAt = 0;
        emit SafePlanPaused();
    }

    /// @notice Safe IGuard pre-execution hook (never blocks legitimate owner transactions).
    function checkTransaction(
        address,
        uint256,
        bytes memory,
        ISafeMinimal.Operation,
        uint256,
        uint256,
        uint256,
        address,
        address payable,
        bytes memory,
        address
    ) external view onlySafe {}

    /// @notice Safe IGuard post-execution hook: automatically refreshes heartbeat on every Safe tx.
    function checkAfterExecution(bytes32, bool success) external onlySafe {
        if (success && active) {
            _recordActivity();
        }
    }

    /// @notice File a handover claim once the Safe has been inactive past heartbeatInterval.
    function fileClaim() external {
        if (!active) revert PlanNotActive();
        if (msg.sender != recipient) revert NotRecipient();
        if (claimFiledAt != 0) revert ClaimAlreadyFiled();
        if (block.timestamp < uint256(lastActivity) + uint256(heartbeatInterval)) {
            revert InactivityNotMet();
        }

        claimFiledAt = uint64(block.timestamp);
        emit ClaimFiled(recipient, claimFiledAt + CHALLENGE_PERIOD);
    }

    /// @notice Transfer Safe ownership to the recipient after the 7-day challenge window.
    function executeHandover() external {
        if (!active) revert PlanNotActive();
        if (claimFiledAt == 0) revert ClaimNotFiled();
        if (block.timestamp < uint256(claimFiledAt) + uint256(CHALLENGE_PERIOD)) {
            revert ChallengePeriodActive();
        }

        address targetRecipient = recipient;
        active = false;
        claimFiledAt = 0;

        ISafeMinimal safeContract = ISafeMinimal(safe);
        if (!safeContract.isOwner(targetRecipient)) {
            bytes memory addData = abi.encodeWithSignature(
                "addOwnerWithThreshold(address,uint256)", targetRecipient, 1
            );
            if (
                !safeContract.execTransactionFromModule(
                    safe, 0, addData, ISafeMinimal.Operation.Call
                )
            ) {
                revert SafeModuleCallFailed();
            }
        }

        address[] memory owners = safeContract.getOwners();
        address prevOwner = SENTINEL_OWNERS;
        for (uint256 i = 0; i < owners.length; ++i) {
            address current = owners[i];
            if (current == targetRecipient) {
                prevOwner = current;
                continue;
            }
            bytes memory removeData = abi.encodeWithSignature(
                "removeOwner(address,address,uint256)",
                prevOwner,
                current,
                1
            );
            if (
                !safeContract.execTransactionFromModule(
                    safe,
                    0,
                    removeData,
                    ISafeMinimal.Operation.Call
                )
            ) {
                revert SafeModuleCallFailed();
            }
        }

        emit SafeHandoverExecuted(targetRecipient, msg.sender);
    }

    /// @notice ERC-165 interface support required by Safe v1.3 and v1.4 GuardManager.setGuard().
    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == 0x01ffc9a7 // IERC165
            || interfaceId == 0xe6d7a83a // Safe v1.3 Guard
            || interfaceId == 0x945b8148; // Safe v1.4 TransactionGuard
    }

    function _recordActivity() internal {
        bool hadClaim = claimFiledAt != 0;
        lastActivity = uint64(block.timestamp);
        claimFiledAt = 0;
        emit ActivityRecorded(lastActivity, hadClaim);
    }
}
