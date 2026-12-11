// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {KithKeyAllowanceContinuity} from "../contracts/allowance/KithKeyAllowanceContinuity.sol";

contract DeployBase is Script {
    function run() external {
        vm.startBroadcast();
        KithKeyAllowanceContinuity allowance = new KithKeyAllowanceContinuity();
        vm.stopBroadcast();

        console2.log("KithKeyAllowanceContinuity deployed at:", address(allowance));
    }
}
