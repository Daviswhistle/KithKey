// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IHandoverTarget {
    function executeHandover(address owner) external;
}

contract MockERC20Reentrant {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    address public target;
    address public victim;
    bool public reentered;

    function setAttack(address target_, address victim_) external {
        target = target_;
        victim = victim_;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        if (!reentered && target != address(0)) {
            reentered = true;
            try IHandoverTarget(target).executeHandover(victim) {
                revert("REENTRANCY_SUCCEEDED");
            } catch {}
        }
        return true;
    }
}
