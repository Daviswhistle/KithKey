// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20Minimal} from "./interfaces/IERC20Minimal.sol";
import {SafeTransferLib} from "./libraries/SafeTransferLib.sol";

/// @title KithKeyAllowanceContinuity
/// @notice Non-custodial ERC-20 continuity contract. Assets remain in the owner's wallet until
///         the heartbeat deadline expires, the designated recipient files a claim, and the
///         mandatory 7-day challenge window elapses without an owner check-in.
contract KithKeyAllowanceContinuity {
    using SafeTransferLib for address;

    uint64 public constant CHALLENGE_PERIOD = 7 days;
    uint64 public constant MIN_INTERVAL = 1 days;
    uint64 public constant MAX_INTERVAL = 365 days;
    uint256 public constant MAX_TOKENS = 10;

    enum PlanStatus {
        Inactive,
        Active,
        Expired,
        Claimed,
        Executable
    }

    struct Plan {
        address recipient;
        uint64 heartbeatInterval;
        uint64 lastCheckIn;
        uint64 claimFiledAt;
        bool active;
        address[] tokens;
    }

    mapping(address => Plan) private _plans;
    uint256 private _locked = 1;

    event PlanConfigured(
        address indexed owner,
        address indexed recipient,
        uint64 heartbeatInterval,
        address[] tokens
    );
    event CheckedIn(address indexed owner, uint64 newLastCheckIn, bool claimCancelled);
    event PlanCancelled(address indexed owner);
    event ClaimFiled(address indexed owner, address indexed recipient, uint64 executableAt);
    event TokenHandoverSucceeded(
        address indexed owner, address indexed recipient, address indexed token, uint256 amount
    );
    event TokenHandoverFailed(
        address indexed owner, address indexed recipient, address indexed token, uint256 amount
    );
    event HandoverExecuted(
        address indexed owner,
        address indexed recipient,
        address indexed executor,
        uint256 tokensTransferred
    );

    error InvalidRecipient();
    error InvalidInterval();
    error InvalidTokens();
    error DuplicateToken();
    error PlanNotActive();
    error NotRecipient();
    error HeartbeatNotExpired();
    error ClaimAlreadyFiled();
    error ClaimNotFiled();
    error ChallengePeriodActive();
    error Reentrancy();

    modifier nonReentrant() {
        if (_locked != 1) revert Reentrancy();
        _locked = 2;
        _;
        _locked = 1;
    }

    /// @notice Create or update the caller's continuity plan and reset the heartbeat timer.
    /// @param recipient Designated trusted contact address that may claim after expiry.
    /// @param heartbeatInterval Inactivity duration before a claim may be filed (1-365 days).
    /// @param tokens Up to 10 unique ERC-20 token addresses covered by this plan.
    function configurePlan(
        address recipient,
        uint64 heartbeatInterval,
        address[] calldata tokens
    ) external {
        if (recipient == address(0) || recipient == msg.sender) revert InvalidRecipient();
        if (heartbeatInterval < MIN_INTERVAL || heartbeatInterval > MAX_INTERVAL) {
            revert InvalidInterval();
        }
        uint256 len = tokens.length;
        if (len == 0 || len > MAX_TOKENS) revert InvalidTokens();

        for (uint256 i = 0; i < len; ++i) {
            address token = tokens[i];
            if (token == address(0)) revert InvalidTokens();
            for (uint256 j = i + 1; j < len; ++j) {
                if (token == tokens[j]) revert DuplicateToken();
            }
        }

        Plan storage plan = _plans[msg.sender];
        plan.recipient = recipient;
        plan.heartbeatInterval = heartbeatInterval;
        plan.lastCheckIn = uint64(block.timestamp);
        plan.claimFiledAt = 0;
        plan.active = true;

        delete plan.tokens;
        for (uint256 i = 0; i < len; ++i) {
            plan.tokens.push(tokens[i]);
        }

        emit PlanConfigured(msg.sender, recipient, heartbeatInterval, tokens);
    }

    /// @notice Reset the caller's heartbeat timer and immediately cancel any pending claim.
    function checkIn() external {
        Plan storage plan = _plans[msg.sender];
        if (!plan.active) revert PlanNotActive();

        bool hadClaim = plan.claimFiledAt != 0;
        plan.lastCheckIn = uint64(block.timestamp);
        plan.claimFiledAt = 0;

        emit CheckedIn(msg.sender, plan.lastCheckIn, hadClaim);
    }

    /// @notice Permanently deactivate the caller's plan and clear any pending claim.
    function cancelPlan() external {
        Plan storage plan = _plans[msg.sender];
        if (!plan.active) revert PlanNotActive();

        plan.active = false;
        plan.claimFiledAt = 0;
        delete plan.tokens;

        emit PlanCancelled(msg.sender);
    }

    /// @notice File a handover claim once the owner's heartbeat deadline has passed.
    /// @dev Only the owner's designated recipient may initiate the 7-day challenge window.
    /// @param owner Wallet address of the plan owner.
    function fileClaim(address owner) external {
        Plan storage plan = _plans[owner];
        if (!plan.active) revert PlanNotActive();
        if (msg.sender != plan.recipient) revert NotRecipient();
        if (plan.claimFiledAt != 0) revert ClaimAlreadyFiled();
        if (block.timestamp < uint256(plan.lastCheckIn) + uint256(plan.heartbeatInterval)) {
            revert HeartbeatNotExpired();
        }

        plan.claimFiledAt = uint64(block.timestamp);
        emit ClaimFiled(owner, plan.recipient, plan.claimFiledAt + CHALLENGE_PERIOD);
    }

    /// @notice Execute the ERC-20 allowance handover strictly to the designated recipient.
    /// @dev Permissionless once the 7-day challenge window has elapsed.
    /// @param owner Wallet address of the plan owner.
    function executeHandover(address owner) external nonReentrant {
        Plan storage plan = _plans[owner];
        if (!plan.active) revert PlanNotActive();
        if (plan.claimFiledAt == 0) revert ClaimNotFiled();
        if (block.timestamp < uint256(plan.claimFiledAt) + uint256(CHALLENGE_PERIOD)) {
            revert ChallengePeriodActive();
        }

        address recipient = plan.recipient;
        address[] memory tokens = plan.tokens;

        plan.active = false;
        plan.claimFiledAt = 0;
        delete plan.tokens;

        uint256 transferredCount = 0;
        for (uint256 i = 0; i < tokens.length; ++i) {
            address token = tokens[i];
            uint256 bal = IERC20Minimal(token).balanceOf(owner);
            if (bal == 0) continue;
            uint256 allowed = IERC20Minimal(token).allowance(owner, address(this));
            uint256 amount = bal < allowed ? bal : allowed;
            if (amount == 0) continue;

            if (token.trySafeTransferFrom(owner, recipient, amount)) {
                emit TokenHandoverSucceeded(owner, recipient, token, amount);
                unchecked {
                    ++transferredCount;
                }
            } else {
                emit TokenHandoverFailed(owner, recipient, token, amount);
            }
        }

        emit HandoverExecuted(owner, recipient, msg.sender, transferredCount);
    }

    /// @notice Read full plan parameters for an owner.
    function getPlan(address owner)
        external
        view
        returns (
            address recipient,
            uint64 heartbeatInterval,
            uint64 lastCheckIn,
            uint64 claimFiledAt,
            bool active,
            address[] memory tokens
        )
    {
        Plan storage plan = _plans[owner];
        return (
            plan.recipient,
            plan.heartbeatInterval,
            plan.lastCheckIn,
            plan.claimFiledAt,
            plan.active,
            plan.tokens
        );
    }

    /// @notice Compute the current lifecycle status of an owner's plan.
    function getPlanStatus(address owner) external view returns (PlanStatus) {
        Plan storage plan = _plans[owner];
        if (!plan.active) return PlanStatus.Inactive;
        if (plan.claimFiledAt != 0) {
            if (block.timestamp >= uint256(plan.claimFiledAt) + uint256(CHALLENGE_PERIOD)) {
                return PlanStatus.Executable;
            }
            return PlanStatus.Claimed;
        }
        if (block.timestamp >= uint256(plan.lastCheckIn) + uint256(plan.heartbeatInterval)) {
            return PlanStatus.Expired;
        }
        return PlanStatus.Active;
    }

    /// @notice Return seconds remaining until heartbeat expiry (0 if already expired or inactive).
    function timeUntilDeadline(address owner) external view returns (uint256) {
        Plan storage plan = _plans[owner];
        if (!plan.active) return 0;
        uint256 deadline = uint256(plan.lastCheckIn) + uint256(plan.heartbeatInterval);
        return block.timestamp >= deadline ? 0 : deadline - block.timestamp;
    }
}
