// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISafeMinimal} from "../../contracts/safe/interfaces/ISafeMinimal.sol";

contract MockSafe is ISafeMinimal {
    address[] private _owners;
    mapping(address => bool) private _isOwner;
    address public module;
    address public guard;

    constructor(address initialOwner) {
        _owners.push(initialOwner);
        _isOwner[initialOwner] = true;
    }

    function setModule(address m) external {
        module = m;
    }

    function setGuard(address g) external {
        if (g != address(0)) {
            (bool ok, bytes memory data) =
                g.staticcall(abi.encodeWithSignature("supportsInterface(bytes4)", bytes4(0xe6d7a83a)));
            require(ok && data.length >= 32 && abi.decode(data, (bool)), "INVALID_GUARD_INTERFACE");
        }
        guard = g;
    }

    function getOwners() external view returns (address[] memory) {
        return _owners;
    }

    function isOwner(address owner) external view returns (bool) {
        return _isOwner[owner];
    }

    function addOwnerWithThreshold(address owner, uint256) external {
        require(msg.sender == address(this), "ONLY_SELF");
        if (!_isOwner[owner]) {
            _owners.push(owner);
            _isOwner[owner] = true;
        }
    }

    function removeOwner(address, address owner, uint256) external {
        require(msg.sender == address(this), "ONLY_SELF");
        require(_isOwner[owner], "NOT_OWNER");
        _isOwner[owner] = false;
        for (uint256 i = 0; i < _owners.length; ++i) {
            if (_owners[i] == owner) {
                _owners[i] = _owners[_owners.length - 1];
                _owners.pop();
                break;
            }
        }
    }

    function simulateSafeTx() external {
        if (guard != address(0)) {
            (bool ok,) = guard.call(
                abi.encodeWithSignature("checkAfterExecution(bytes32,bool)", bytes32(0), true)
            );
            require(ok, "GUARD_FAILED");
        }
    }

    function execTransactionFromModule(
        address to,
        uint256 value,
        bytes memory data,
        Operation
    ) external returns (bool success) {
        require(msg.sender == module, "ONLY_MODULE");
        (success,) = to.call{value: value}(data);
    }
}
