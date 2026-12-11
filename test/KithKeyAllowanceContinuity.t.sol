// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {KithKeyAllowanceContinuity} from "../contracts/allowance/KithKeyAllowanceContinuity.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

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
}
