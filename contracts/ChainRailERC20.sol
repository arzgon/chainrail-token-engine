// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title ChainRailERC20
 * @notice Standard Uniswap V3 & ERC-4337 compatible ERC-20 deployed by MultiTokenFactory.
 *         Supports fixed supply or capped minting, gasless EIP-2612 approvals, and emergency pause.
 */
contract ChainRailERC20 is ERC20, ERC20Burnable, ERC20Permit, Pausable, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");

    uint8 private immutable _customDecimals;
    uint256 public immutable maxSupply;
    string public tenantId;

    event TokenMetadataUpdated(string indexed tenantId, address indexed admin);

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 initialSupply_,
        uint256 maxSupply_,
        address admin_,
        string memory tenantId_
    ) ERC20(name_, symbol_) ERC20Permit(name_) {
        require(admin_ != address(0), "ChainRailERC20: zero admin");
        require(maxSupply_ == 0 || maxSupply_ >= initialSupply_, "ChainRailERC20: cap below initial");

        _customDecimals = decimals_;
        maxSupply = maxSupply_;
        tenantId = tenantId_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin_);
        _grantRole(MINTER_ROLE, admin_);
        _grantRole(PAUSER_ROLE, admin_);

        if (initialSupply_ > 0) {
            _mint(admin_, initialSupply_);
        }

        emit TokenMetadataUpdated(tenantId_, admin_);
    }

    function decimals() public view virtual override returns (uint8) {
        return _customDecimals;
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        if (maxSupply > 0) {
            require(totalSupply() + amount <= maxSupply, "ChainRailERC20: cap exceeded");
        }
        _mint(to, amount);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function _update(address from, address to, uint256 value) internal virtual override whenNotPaused {
        super._update(from, to, value);
    }
}
