// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {KithKeyAllowanceContinuity} from "../contracts/allowance/KithKeyAllowanceContinuity.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {MockERC20NoReturn} from "./mocks/MockERC20NoReturn.sol";
import {MockERC20Reentrant} from "./mocks/MockERC20Reentrant.sol";
import {MockERC20Failing} from "./mocks/MockERC20Failing.sol";

contract KithKeyAllowanceContinuityTest is Test {
    KithKeyAllowanceContinuity internal continuity;
    MockERC20 internal usdc;
    MockERC20 internal weth;

    address internal owner = address(0xA11CE);
    address internal recipient = address(0xB0B);
    address internal relayer = address(0xCAFE);

    function setUp() public {
        continuity = new KithKeyAllowanceContinuity();
        usdc = new MockERC20("USD Coin", "USDC", 6);
        weth = new MockERC20("Wrapped Ether", "WETH", 18);

        usdc.mint(owner, 10_000e6);
        weth.mint(owner, 5 ether);

        vm.startPrank(owner);
        usdc.approve(address(continuity), type(uint256).max);
        weth.approve(address(continuity), 2 ether);
        vm.stopPrank();
    }

    function _defaultTokens() internal view returns (address[] memory tokens) {
        tokens = new address[](2);
        tokens[0] = address(usdc);
        tokens[1] = address(weth);
    }

    function test_ConfigureCheckInAndCancel() public {
        vm.prank(owner);
        continuity.configurePlan(recipient, 90 days, _defaultTokens());

        assertEq(
            uint8(continuity.getPlanStatus(owner)),
            uint8(KithKeyAllowanceContinuity.PlanStatus.Active)
        );
        assertEq(usdc.balanceOf(owner), 10_000e6);

        vm.warp(block.timestamp + 45 days);
        vm.prank(owner);
        continuity.checkIn();
        assertEq(continuity.timeUntilDeadline(owner), 90 days);

        vm.prank(owner);
        continuity.cancelPlan();
        assertEq(
            uint8(continuity.getPlanStatus(owner)),
            uint8(KithKeyAllowanceContinuity.PlanStatus.Inactive)
        );
    }

    function test_OwnerCheckInCancelsPendingClaim() public {
        vm.prank(owner);
        continuity.configurePlan(recipient, 30 days, _defaultTokens());

        vm.warp(block.timestamp + 31 days);
        vm.prank(recipient);
        continuity.fileClaim(owner);
        assertEq(
            uint8(continuity.getPlanStatus(owner)),
            uint8(KithKeyAllowanceContinuity.PlanStatus.Claimed)
        );

        vm.warp(block.timestamp + 6 days);
        vm.prank(owner);
        continuity.checkIn();
        assertEq(
            uint8(continuity.getPlanStatus(owner)),
            uint8(KithKeyAllowanceContinuity.PlanStatus.Active)
        );

        vm.expectRevert(KithKeyAllowanceContinuity.ClaimNotFiled.selector);
        continuity.executeHandover(owner);
    }

    function test_PermissionlessHandoverAfterChallengePeriod() public {
        vm.prank(owner);
        continuity.configurePlan(recipient, 30 days, _defaultTokens());

        vm.warp(block.timestamp + 30 days);
        vm.prank(recipient);
        continuity.fileClaim(owner);

        vm.warp(block.timestamp + 7 days - 1);
        vm.expectRevert(KithKeyAllowanceContinuity.ChallengePeriodActive.selector);
        vm.prank(relayer);
        continuity.executeHandover(owner);

        vm.warp(block.timestamp + 1);
        vm.prank(relayer);
        continuity.executeHandover(owner);

        assertEq(usdc.balanceOf(recipient), 10_000e6);
        assertEq(weth.balanceOf(recipient), 2 ether);
        assertEq(weth.balanceOf(owner), 3 ether);
        assertEq(
            uint8(continuity.getPlanStatus(owner)),
            uint8(KithKeyAllowanceContinuity.PlanStatus.Inactive)
        );
    }

    function test_RevertUnauthorizedClaimOrDuplicateTokens() public {
        address[] memory dup = new address[](2);
        dup[0] = address(usdc);
        dup[1] = address(usdc);
        vm.expectRevert(KithKeyAllowanceContinuity.DuplicateToken.selector);
        vm.prank(owner);
        continuity.configurePlan(recipient, 30 days, dup);

        vm.prank(owner);
        continuity.configurePlan(recipient, 30 days, _defaultTokens());

        vm.warp(block.timestamp + 31 days);
        vm.expectRevert(KithKeyAllowanceContinuity.NotRecipient.selector);
        vm.prank(relayer);
        continuity.fileClaim(owner);
    }

    function test_SupportsNonStandardNoReturnToken() public {
        MockERC20NoReturn usdtLike = new MockERC20NoReturn();
        usdtLike.mint(owner, 500e6);
        vm.startPrank(owner);
        usdtLike.approve(address(continuity), 500e6);
        address[] memory toks = new address[](1);
        toks[0] = address(usdtLike);
        continuity.configurePlan(recipient, 10 days, toks);
        vm.stopPrank();

        vm.warp(block.timestamp + 10 days);
        vm.prank(recipient);
        continuity.fileClaim(owner);

        vm.warp(block.timestamp + 7 days);
        continuity.executeHandover(owner);
        assertEq(usdtLike.balanceOf(recipient), 500e6);
    }

    function test_ReentrancyGuardBlocksNestedHandover() public {
        MockERC20Reentrant evil = new MockERC20Reentrant();
        evil.mint(owner, 100 ether);
        evil.setAttack(address(continuity), owner);
        vm.startPrank(owner);
        evil.approve(address(continuity), 100 ether);
        address[] memory toks = new address[](1);
        toks[0] = address(evil);
        continuity.configurePlan(recipient, 7 days, toks);
        vm.stopPrank();

        vm.warp(block.timestamp + 7 days);
        vm.prank(recipient);
        continuity.fileClaim(owner);

        vm.warp(block.timestamp + 7 days);
        continuity.executeHandover(owner);
        assertTrue(evil.reentered());
        assertEq(evil.balanceOf(recipient), 100 ether);
    }

    function test_RevertWhenExceedingMaxTokens() public {
        address[] memory tooMany = new address[](11);
        for (uint256 i = 0; i < 11; ++i) {
            tooMany[i] = address(uint160(0x1000 + i));
        }
        vm.expectRevert(KithKeyAllowanceContinuity.InvalidTokens.selector);
        vm.prank(owner);
        continuity.configurePlan(recipient, 30 days, tooMany);
    }

    function test_SingleFailingTokenDoesNotBlockHealthyTokens() public {
        MockERC20Failing blocked = new MockERC20Failing();
        blocked.mint(owner, 1_000e6);
        vm.startPrank(owner);
        blocked.approve(address(continuity), 1_000e6);
        address[] memory toks = new address[](2);
        toks[0] = address(blocked);
        toks[1] = address(usdc);
        continuity.configurePlan(recipient, 14 days, toks);
        vm.stopPrank();

        vm.warp(block.timestamp + 14 days);
        vm.prank(recipient);
        continuity.fileClaim(owner);

        vm.warp(block.timestamp + 7 days);
        continuity.executeHandover(owner);

        // Healthy USDC still transfers even though blocked token reverted
        assertEq(usdc.balanceOf(recipient), 10_000e6);
        assertEq(blocked.balanceOf(owner), 1_000e6);
    }
}
