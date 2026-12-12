// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {KithKeySafeContinuity} from "../contracts/safe/KithKeySafeContinuity.sol";

contract DeploySafeModule is Script {
    function run() external {
        address safeAddress = vm.envAddress("SAFE_ADDRESS");
        address recipientAddress = vm.envAddress("RECIPIENT_ADDRESS");
        uint64 intervalDays = uint64(vm.envOr("HEARTBEAT_DAYS", uint256(90)));

        vm.startBroadcast();
        KithKeySafeContinuity mod =
            new KithKeySafeContinuity(safeAddress, recipientAddress, intervalDays * 1 days);
        vm.stopBroadcast();

        console2.log("KithKeySafeContinuity deployed at:", address(mod));
    }
}
