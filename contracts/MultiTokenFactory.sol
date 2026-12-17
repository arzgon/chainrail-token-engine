// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./ChainRailERC20.sol";

/**
 * @title MultiTokenFactory
 * @notice Deterministic CREATE2 ERC-20 Token Factory for white-label multi-chain ecosystems.
 *         Primary hub on Polygon PoS / Amoy; deployable with identical salt mechanics on Base, Arbitrum, and pluggable EVM chains.
 */
contract MultiTokenFactory is Ownable {
    struct TokenRecord {
        address tokenAddress;
        address admin;
        string tenantId;
        string name;
        string symbol;
        uint8 decimals;
        uint256 initialSupply;
        uint256 maxSupply;
        uint64 createdAt;
    }

    TokenRecord[] public deployedTokens;
    mapping(string => address[]) private _tenantTokens;
    mapping(address => bool) public isFactoryToken;

    event TokenDeployed(
        address indexed tokenAddress,
        string indexed tenantIdHash,
        address indexed admin,
        string tenantId,
        string name,
        string symbol,
        uint8 decimals,
        uint256 initialSupply,
        uint256 maxSupply,
        bytes32 salt
    );

    constructor(address initialOwner) Ownable(initialOwner) {}

    /**
     * @notice Deploy a new standard ERC-20 token deterministically using CREATE2.
     */
    function deployToken(
        string calldata name,
        string calldata symbol,
        uint8 decimals_,
        uint256 initialSupply,
        uint256 maxSupply,
        address admin,
        string calldata tenantId,
        bytes32 salt
    ) external returns (address tokenAddress) {
        require(bytes(name).length > 0 && bytes(symbol).length > 0, "Factory: empty metadata");
        require(admin != address(0), "Factory: zero admin");

        bytes32 finalSalt = keccak256(abi.encode(msg.sender, tenantId, symbol, salt));

        ChainRailERC20 token = new ChainRailERC20{salt: finalSalt}(
            name,
            symbol,
            decimals_,
            initialSupply,
            maxSupply,
            admin,
            tenantId
        );

        tokenAddress = address(token);
        isFactoryToken[tokenAddress] = true;

        deployedTokens.push(
            TokenRecord({
                tokenAddress: tokenAddress,
                admin: admin,
                tenantId: tenantId,
                name: name,
                symbol: symbol,
                decimals: decimals_,
                initialSupply: initialSupply,
                maxSupply: maxSupply,
                createdAt: uint64(block.timestamp)
            })
        );

        _tenantTokens[tenantId].push(tokenAddress);

        emit TokenDeployed(
            tokenAddress,
            tenantId,
            admin,
            tenantId,
            name,
            symbol,
            decimals_,
            initialSupply,
            maxSupply,
            finalSalt
        );
    }

    function predictTokenAddress(
        address deployer,
        string calldata name,
        string calldata symbol,
        uint8 decimals_,
        uint256 initialSupply,
        uint256 maxSupply,
        address admin,
        string calldata tenantId,
        bytes32 salt
    ) external view returns (address) {
        bytes32 finalSalt = keccak256(abi.encode(deployer, tenantId, symbol, salt));
        bytes memory bytecode = abi.encodePacked(
            type(ChainRailERC20).creationCode,
            abi.encode(name, symbol, decimals_, initialSupply, maxSupply, admin, tenantId)
        );
        bytes32 hash = keccak256(abi.encodePacked(bytes1(0xff), address(this), finalSalt, keccak256(bytecode)));
        return address(uint160(uint256(hash)));
    }

    function getTenantTokens(string calldata tenantId) external view returns (address[] memory) {
        return _tenantTokens[tenantId];
    }

    function totalTokensDeployed() external view returns (uint256) {
        return deployedTokens.length;
    }
}
