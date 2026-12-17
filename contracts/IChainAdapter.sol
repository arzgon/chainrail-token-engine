// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title IChainAdapter
 * @notice Pluggable multi-chain adapter registry contract interface.
 *         Enables ChainRail to anchor primary settlement on Polygon PoS while plugging in
 *         Base, Arbitrum, Optimism, and custom EVM rollups dynamically.
 */
interface IChainAdapter {
    struct ChainDeploymentConfig {
        uint256 chainId;
        string name;
        address tokenFactory;
        address escrowRouter;
        address usdcAddress;
        address uniswapV3Factory;
        address entryPoint4337;
        bool active;
    }

    event ChainAdapterRegistered(
        uint256 indexed chainId,
        string name,
        address tokenFactory,
        address escrowRouter
    );

    event CrossChainRouteInitialized(
        uint256 indexed sourceChainId,
        uint256 indexed destinationChainId,
        address indexed token,
        uint256 liquidityAmount
    );

    function registerChain(ChainDeploymentConfig calldata config) external;
    function getChainConfig(uint256 chainId) external view returns (ChainDeploymentConfig memory);
    function isChainSupported(uint256 chainId) external view returns (bool);
}
