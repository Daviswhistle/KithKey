// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {KithKeySafeContinuity} from "../contracts/safe/KithKeySafeContinuity.sol";
import {MockSafe} from "./mocks/MockSafe.sol";

contract KithKeySafeContinuityTest is Test {
    MockSafe internal safe;
    KithKeySafeContinuity internal module;

    address internal originalOwner = address(0xA11CE);
    address internal recipient = address(0xB0B);
    address internal relayer = address(0xCAFE);

    function setUp() public {
        safe = new MockSafe(originalOwner);
        module = new KithKeySafeContinuity(address(safe), recipient, 90 days);
        safe.setModule(address(module));
        safe.setGuard(address(module));
    }

    function test_SafeTxAutomaticallyRefreshesHeartbeat() public {
        vm.warp(block.timestamp + 80 days);
        safe.simulateSafeTx();

        vm.warp(block.timestamp + 20 days);
        vm.expectRevert(KithKeySafeContinuity.InactivityNotMet.selector);
        vm.prank(recipient);
        module.fileClaim();
    }

    function test_SafeHandoverTransfersOwnershipAfter7Days() public {
        vm.warp(block.timestamp + 90 days);
        vm.prank(recipient);
        module.fileClaim();

        vm.warp(block.timestamp + 7 days);
        vm.prank(relayer);
        module.executeHandover();

        assertTrue(safe.isOwner(recipient));
        assertFalse(safe.isOwner(originalOwner));
        assertFalse(module.active());
    }
}
