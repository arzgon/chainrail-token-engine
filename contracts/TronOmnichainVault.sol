// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./TronTRC20AndSponsor.sol";

/**
 * @title TronSatelliteOFT
 * @notice TVM-compatible Burn & Mint satellite TRC-20 for TRON Mainnet, Nile, or any custom TVM chain.
 *         Enforces zero initial supply, replay protection, daily mint caps, single-tx limits,
 *         peer verification, and 2-step ownership transfer matching EVM ArzRailSatelliteOFT.
 */
contract TronSatelliteOFT {
    string public name;
    string public symbol;
    uint8 public immutable decimals;
    uint256 public immutable homeChainId;
    uint256 public immutable globalMaxSupply;
    uint256 public totalSupply;

    address public owner;
    address public pendingOwner;
    address public bridgeRelayer;
    bool public paused;
    uint256 public maxSingleTransfer; // 0 = uncapped

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(uint64 => bytes32) public peers;
    mapping(uint64 => bool) public supportedRemoteDomains;
    mapping(uint64 => uint256) public domainDailyMintCap;
    mapping(uint64 => uint256) public domainDailyMinted;
    mapping(uint64 => uint256) public domainWindowStart;
    mapping(bytes32 => bool) public processedMessages;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event OwnershipTransferStarted(address indexed currentOwner, address indexed pendingOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event BridgeRelayerUpdated(address indexed previousRelayer, address indexed newRelayer);
    event PeerConfigured(uint64 indexed remoteDomain, bytes32 peer, uint256 dailyMintCap);
    event OutboundLimitUpdated(uint256 maxSingleTx);
    event CrossChainMinted(uint64 indexed srcDomain, bytes32 indexed messageId, address indexed recipient, uint256 amount);
    event CrossChainBurned(uint64 indexed dstDomain, address indexed sender, bytes32 indexed recipient, uint256 amount, bytes32 nonceId);

    modifier onlyOwner() {
        require(msg.sender == owner, "TronOFT: not owner");
        _;
    }

    modifier onlyBridge() {
        require(msg.sender == bridgeRelayer || msg.sender == owner, "TronOFT: not bridge");
        _;
    }

    modifier whenNotPaused() {
        require(!paused, "TronOFT: paused");
        _;
    }

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 homeChainId_,
        uint256 globalMaxSupply_,
        address owner_
    ) {
        require(owner_ != address(0), "TronOFT: zero owner");
        name = name_;
        symbol = symbol_;
        decimals = decimals_;
        homeChainId = homeChainId_;
        globalMaxSupply = globalMaxSupply_;
        owner = owner_;
        bridgeRelayer = owner_;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "TronOFT: zero new owner");
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        require(msg.sender == pendingOwner, "TronOFT: not pending owner");
        address prev = owner;
        owner = pendingOwner;
        pendingOwner = address(0);
        emit OwnershipTransferred(prev, owner);
    }

    function setBridgeRelayer(address relayer_) external onlyOwner {
        require(relayer_ != address(0), "TronOFT: zero relayer");
        address prev = bridgeRelayer;
        bridgeRelayer = relayer_;
        emit BridgeRelayerUpdated(prev, relayer_);
    }

    function setPeer(uint64 remoteDomain, bytes32 peer, uint256 dailyMintCap) external onlyOwner {
        require(remoteDomain != 0, "TronOFT: zero domain");
        peers[remoteDomain] = peer;
        supportedRemoteDomains[remoteDomain] = peer != bytes32(0);
        domainDailyMintCap[remoteDomain] = dailyMintCap;
        emit PeerConfigured(remoteDomain, peer, dailyMintCap);
    }

    function setOutboundLimit(uint256 maxSingleTx_) external onlyOwner {
        maxSingleTransfer = maxSingleTx_;
        emit OutboundLimitUpdated(maxSingleTx_);
    }

    function isPeer(uint64 remoteDomain, bytes32 peer) external view returns (bool) {
        return supportedRemoteDomains[remoteDomain] && peers[remoteDomain] == peer;
    }

    function remainingDailyMint(uint64 srcDomain) external view returns (uint256) {
        uint256 cap = domainDailyMintCap[srcDomain];
        if (cap == 0) return type(uint256).max;
        if (block.timestamp >= domainWindowStart[srcDomain] + 1 days) return cap;
        if (domainDailyMinted[srcDomain] >= cap) return 0;
        return cap - domainDailyMinted[srcDomain];
    }

    function setPaused(bool next_) external onlyOwner {
        paused = next_;
    }

    function transfer(address to, uint256 value) external whenNotPaused returns (bool) {
        require(to != address(0), "TronOFT: zero to");
        require(balanceOf[msg.sender] >= value, "TronOFT: insufficient balance");
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        emit Transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external whenNotPaused returns (bool) {
        require(to != address(0), "TronOFT: zero to");
        require(balanceOf[from] >= value, "TronOFT: insufficient balance");
        require(allowance[from][msg.sender] >= value, "TronOFT: allowance exceeded");
        allowance[from][msg.sender] -= value;
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
        return true;
    }

    function mintFromBridge(
        uint64 srcDomain,
        bytes32 messageId,
        address recipient,
        uint256 amount
    ) external onlyBridge whenNotPaused {
        require(supportedRemoteDomains[srcDomain], "TronOFT: domain disabled");
        require(recipient != address(0), "TronOFT: zero recipient");
        require(amount > 0, "TronOFT: zero amount");
        require(!processedMessages[messageId], "TronOFT: message replayed");
        if (globalMaxSupply > 0) {
            require(totalSupply + amount <= globalMaxSupply, "TronOFT: exceeds global max");
        }
        uint256 cap = domainDailyMintCap[srcDomain];
        if (cap > 0) {
            if (block.timestamp >= domainWindowStart[srcDomain] + 1 days) {
                domainWindowStart[srcDomain] = block.timestamp;
                domainDailyMinted[srcDomain] = 0;
            }
            require(domainDailyMinted[srcDomain] + amount <= cap, "TronOFT: daily mint cap exceeded");
            domainDailyMinted[srcDomain] += amount;
        }
        processedMessages[messageId] = true;
        totalSupply += amount;
        balanceOf[recipient] += amount;
        emit Transfer(address(0), recipient, amount);
        emit CrossChainMinted(srcDomain, messageId, recipient, amount);
    }

    function burnForBridge(
        uint64 dstDomain,
        bytes32 recipient,
        uint256 amount,
        bytes32 nonceId
    ) external whenNotPaused {
        require(supportedRemoteDomains[dstDomain], "TronOFT: domain disabled");
        require(recipient != bytes32(0), "TronOFT: zero recipient");
        require(amount > 0, "TronOFT: zero amount");
        if (maxSingleTransfer > 0) {
            require(amount <= maxSingleTransfer, "TronOFT: exceeds single transfer cap");
        }
        require(balanceOf[msg.sender] >= amount, "TronOFT: insufficient balance");
        balanceOf[msg.sender] -= amount;
        totalSupply -= amount;
        emit Transfer(msg.sender, address(0), amount);
        emit CrossChainBurned(dstDomain, msg.sender, recipient, amount, nonceId);
    }
}
