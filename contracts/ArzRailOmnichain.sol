// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/Pausable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title ArzRailHomeLockbox
 * @notice Chain-agnostic Home Chain Lock & Release vault for omnichain tokens.
 *         Wraps ONE canonical ERC-20 token on ANY chosen Home Chain (so its max supply stays
 *         the single source of truth). Compatible with LayerZero V2 OFTAdapter and Chainlink CCIP
 *         LockReleaseTokenPool patterns via role-gated bridge adapters.
 */
contract ArzRailHomeLockbox is Pausable, ReentrancyGuard, AccessControl {
    using SafeERC20 for IERC20;

    bytes32 public constant BRIDGE_ROLE = keccak256("BRIDGE_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant CONFIG_ROLE = keccak256("CONFIG_ROLE");

    enum BridgeFramework {
        LAYERZERO_OFT,
        CHAINLINK_CCIP,
        HYBRID_ADAPTER
    }

    IERC20 public immutable canonicalToken;
    uint256 public immutable homeChainId;
    uint256 public immutable canonicalMaxSupply;
    BridgeFramework public framework;

    address public messagingEndpoint; // LayerZero EndpointV2 or Chainlink CCIP Router
    uint256 public lockedSupply;
    uint256 public defaultDailyOutboundCap; // 0 = uncapped
    uint256 public maxSingleTransfer; // 0 = uncapped

    // Remote chain domain ID (LayerZero EID or CCIP Chain Selector hash) => peer contract (bytes32 for EVM/TVM/non-EVM support)
    mapping(uint64 => bytes32) public peers;
    mapping(uint64 => bool) public supportedRemoteDomains;
    mapping(uint64 => uint256) public domainDailyOutboundCap;
    mapping(uint64 => uint256) public domainDailyOutboundUsed;
    mapping(uint64 => uint256) public domainWindowStart;
    mapping(uint64 => uint256) public netBridgedByDomain;

    // Cross-chain replay protection
    mapping(bytes32 => bool) public processedMessages;

    event PeerConfigured(uint64 indexed remoteDomain, bytes32 peer, uint256 dailyCap);
    event MessagingEndpointUpdated(address indexed endpoint, BridgeFramework framework);
    event CrossChainLocked(
        uint64 indexed dstDomain,
        address indexed sender,
        bytes32 indexed recipient,
        uint256 amount,
        uint256 newLockedSupply,
        bytes32 nonceId
    );
    event CrossChainReleased(
        uint64 indexed srcDomain,
        bytes32 indexed messageId,
        address indexed recipient,
        uint256 amount,
        uint256 newLockedSupply
    );
    event OutboundLimitsUpdated(uint256 defaultDailyCap, uint256 maxSingleTx);

    constructor(
        address canonicalToken_,
        uint256 canonicalMaxSupply_,
        address admin_,
        address messagingEndpoint_,
        BridgeFramework framework_
    ) {
        require(canonicalToken_ != address(0), "Lockbox: zero token");
        require(admin_ != address(0), "Lockbox: zero admin");

        canonicalToken = IERC20(canonicalToken_);
        homeChainId = block.chainid;
        canonicalMaxSupply = canonicalMaxSupply_;
        messagingEndpoint = messagingEndpoint_;
        framework = framework_;

        _grantRole(DEFAULT_ADMIN_ROLE, admin_);
        _grantRole(BRIDGE_ROLE, admin_);
        _grantRole(PAUSER_ROLE, admin_);
        _grantRole(CONFIG_ROLE, admin_);
    }

    function setPeer(
        uint64 remoteDomain,
        bytes32 peer,
        uint256 customDailyCap
    ) external onlyRole(CONFIG_ROLE) {
        require(remoteDomain != 0, "Lockbox: zero domain");
        peers[remoteDomain] = peer;
        supportedRemoteDomains[remoteDomain] = peer != bytes32(0);
        domainDailyOutboundCap[remoteDomain] = customDailyCap;
        emit PeerConfigured(remoteDomain, peer, customDailyCap);
    }

    function setMessagingEndpoint(
        address endpoint_,
        BridgeFramework framework_
    ) external onlyRole(CONFIG_ROLE) {
        messagingEndpoint = endpoint_;
        framework = framework_;
        emit MessagingEndpointUpdated(endpoint_, framework_);
    }

    function setOutboundLimits(
        uint256 defaultDailyCap_,
        uint256 maxSingleTx_
    ) external onlyRole(CONFIG_ROLE) {
        defaultDailyOutboundCap = defaultDailyCap_;
        maxSingleTransfer = maxSingleTx_;
        emit OutboundLimitsUpdated(defaultDailyCap_, maxSingleTx_);
    }

    /**
     * @notice Lock canonical tokens on the Home Chain to mint an identical amount on a connected satellite chain.
     */
    function lockForBridge(
        uint64 dstDomain,
        bytes32 recipient,
        uint256 amount,
        bytes32 nonceId
    ) external whenNotPaused nonReentrant {
        require(supportedRemoteDomains[dstDomain], "Lockbox: remote domain disabled");
        require(recipient != bytes32(0), "Lockbox: zero recipient");
        require(amount > 0, "Lockbox: zero amount");
        if (maxSingleTransfer > 0) {
            require(amount <= maxSingleTransfer, "Lockbox: exceeds single transfer cap");
        }

        _consumeDailyLimit(dstDomain, amount);

        canonicalToken.safeTransferFrom(msg.sender, address(this), amount);
        lockedSupply += amount;
        netBridgedByDomain[dstDomain] += amount;

        if (canonicalMaxSupply > 0) {
            require(lockedSupply <= canonicalMaxSupply, "Lockbox: locked exceeds canonical max");
        }

        emit CrossChainLocked(dstDomain, msg.sender, recipient, amount, lockedSupply, nonceId);
    }

    /**
     * @notice Release canonical tokens back on the Home Chain after an equal burn on a connected satellite chain.
     */
    function releaseFromBridge(
        uint64 srcDomain,
        bytes32 messageId,
        address recipient,
        uint256 amount
    ) external onlyRole(BRIDGE_ROLE) whenNotPaused nonReentrant {
        require(supportedRemoteDomains[srcDomain], "Lockbox: remote domain disabled");
        require(recipient != address(0), "Lockbox: zero recipient");
        require(amount > 0, "Lockbox: zero amount");
        require(!processedMessages[messageId], "Lockbox: message already processed");
        require(amount <= lockedSupply, "Lockbox: release exceeds locked supply");

        processedMessages[messageId] = true;
        lockedSupply -= amount;
        if (netBridgedByDomain[srcDomain] >= amount) {
            netBridgedByDomain[srcDomain] -= amount;
        } else {
            netBridgedByDomain[srcDomain] = 0;
        }

        canonicalToken.safeTransfer(recipient, amount);

        emit CrossChainReleased(srcDomain, messageId, recipient, amount, lockedSupply);
    }

    function _consumeDailyLimit(uint64 domain, uint256 amount) internal {
        uint256 cap = domainDailyOutboundCap[domain] > 0
            ? domainDailyOutboundCap[domain]
            : defaultDailyOutboundCap;
        if (cap == 0) return;

        if (block.timestamp >= domainWindowStart[domain] + 1 days) {
            domainWindowStart[domain] = block.timestamp;
            domainDailyOutboundUsed[domain] = 0;
        }
        require(
            domainDailyOutboundUsed[domain] + amount <= cap,
            "Lockbox: daily outbound cap exceeded"
        );
        domainDailyOutboundUsed[domain] += amount;
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    function isPeer(uint64 remoteDomain, bytes32 peer) external view returns (bool) {
        return supportedRemoteDomains[remoteDomain] && peers[remoteDomain] == peer;
    }

    function remainingDailyOutbound(uint64 domain) external view returns (uint256) {
        uint256 cap = domainDailyOutboundCap[domain] > 0
            ? domainDailyOutboundCap[domain]
            : defaultDailyOutboundCap;
        if (cap == 0) return type(uint256).max;
        if (block.timestamp >= domainWindowStart[domain] + 1 days) return cap;
        if (domainDailyOutboundUsed[domain] >= cap) return 0;
        return cap - domainDailyOutboundUsed[domain];
    }

    /**
     * @notice Recover canonical tokens mistakenly sent directly to the Lockbox WITHOUT ever touching locked backing.
     */
    function rescueUnaccountedTokens(
        address recipient,
        uint256 amount
    ) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        require(recipient != address(0), "Lockbox: zero recipient");
        uint256 currentBalance = canonicalToken.balanceOf(address(this));
        require(currentBalance > lockedSupply, "Lockbox: no excess tokens");
        uint256 excess = currentBalance - lockedSupply;
        require(amount > 0 && amount <= excess, "Lockbox: exceeds unaccounted excess");
        canonicalToken.safeTransfer(recipient, amount);
    }
}

/**
 * @title ArzRailSatelliteOFT
 * @notice Chain-agnostic Burn & Mint satellite ERC-20 for ANY EVM expansion chain.
 *         Starts at ZERO supply — tokens can ONLY be minted when an equal amount is locked
 *         on the canonical Home Chain (or burned on another peered satellite chain).
 */
contract ArzRailSatelliteOFT is
    ERC20,
    ERC20Burnable,
    ERC20Permit,
    Pausable,
    ReentrancyGuard,
    AccessControl
{
    bytes32 public constant BRIDGE_ROLE = keccak256("BRIDGE_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant CONFIG_ROLE = keccak256("CONFIG_ROLE");

    uint8 private immutable _customDecimals;
    uint256 public immutable homeChainId;
    uint256 public immutable globalMaxSupply;
    address public messagingEndpoint;
    bytes32 public homeLockboxPeer;
    uint64 public homeDomain;
    uint256 public maxSingleTransfer; // 0 = uncapped

    mapping(uint64 => bytes32) public peers;
    mapping(uint64 => bool) public supportedRemoteDomains;
    mapping(uint64 => uint256) public domainDailyMintCap;
    mapping(uint64 => uint256) public domainDailyMinted;
    mapping(uint64 => uint256) public domainWindowStart;
    mapping(bytes32 => bool) public processedMessages;

    event PeerConfigured(uint64 indexed remoteDomain, bytes32 peer, uint256 dailyMintCap);
    event OutboundLimitUpdated(uint256 maxSingleTx);
    event MessagingEndpointUpdated(address indexed endpoint);
    event CrossChainMinted(
        uint64 indexed srcDomain,
        bytes32 indexed messageId,
        address indexed recipient,
        uint256 amount,
        uint256 newChainSupply
    );
    event CrossChainBurned(
        uint64 indexed dstDomain,
        address indexed sender,
        bytes32 indexed recipient,
        uint256 amount,
        uint256 newChainSupply,
        bytes32 nonceId
    );

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 homeChainId_,
        uint64 homeDomain_,
        uint256 globalMaxSupply_,
        address admin_,
        address messagingEndpoint_,
        bytes32 homeLockboxPeer_
    ) ERC20(name_, symbol_) ERC20Permit(name_) {
        require(admin_ != address(0), "SatelliteOFT: zero admin");
        require(bytes(name_).length > 0 && bytes(symbol_).length > 0, "SatelliteOFT: empty metadata");

        _customDecimals = decimals_;
        homeChainId = homeChainId_;
        homeDomain = homeDomain_;
        globalMaxSupply = globalMaxSupply_;
        messagingEndpoint = messagingEndpoint_;
        homeLockboxPeer = homeLockboxPeer_;

        if (homeDomain_ != 0 && homeLockboxPeer_ != bytes32(0)) {
            peers[homeDomain_] = homeLockboxPeer_;
            supportedRemoteDomains[homeDomain_] = true;
        }

        _grantRole(DEFAULT_ADMIN_ROLE, admin_);
        _grantRole(BRIDGE_ROLE, admin_);
        _grantRole(PAUSER_ROLE, admin_);
        _grantRole(CONFIG_ROLE, admin_);
    }

    function decimals() public view virtual override returns (uint8) {
        return _customDecimals;
    }

    function setPeer(
        uint64 remoteDomain,
        bytes32 peer,
        uint256 dailyMintCap
    ) external onlyRole(CONFIG_ROLE) {
        require(remoteDomain != 0, "SatelliteOFT: zero domain");
        peers[remoteDomain] = peer;
        supportedRemoteDomains[remoteDomain] = peer != bytes32(0);
        domainDailyMintCap[remoteDomain] = dailyMintCap;
        if (remoteDomain == homeDomain) {
            homeLockboxPeer = peer;
        }
        emit PeerConfigured(remoteDomain, peer, dailyMintCap);
    }

    function setMessagingEndpoint(address endpoint_) external onlyRole(CONFIG_ROLE) {
        messagingEndpoint = endpoint_;
        emit MessagingEndpointUpdated(endpoint_);
    }

    function setOutboundLimit(uint256 maxSingleTx_) external onlyRole(CONFIG_ROLE) {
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

    /**
     * @notice Mint tokens ONLY via an authorized bridge message corresponding to a Home lock or peer burn.
     */
    function mintFromBridge(
        uint64 srcDomain,
        bytes32 messageId,
        address recipient,
        uint256 amount
    ) external onlyRole(BRIDGE_ROLE) whenNotPaused nonReentrant {
        require(supportedRemoteDomains[srcDomain], "SatelliteOFT: remote domain disabled");
        require(recipient != address(0), "SatelliteOFT: zero recipient");
        require(amount > 0, "SatelliteOFT: zero amount");
        require(!processedMessages[messageId], "SatelliteOFT: message already processed");

        if (globalMaxSupply > 0) {
            require(totalSupply() + amount <= globalMaxSupply, "SatelliteOFT: exceeds global max");
        }

        uint256 cap = domainDailyMintCap[srcDomain];
        if (cap > 0) {
            if (block.timestamp >= domainWindowStart[srcDomain] + 1 days) {
                domainWindowStart[srcDomain] = block.timestamp;
                domainDailyMinted[srcDomain] = 0;
            }
            require(domainDailyMinted[srcDomain] + amount <= cap, "SatelliteOFT: daily mint cap exceeded");
            domainDailyMinted[srcDomain] += amount;
        }

        processedMessages[messageId] = true;
        _mint(recipient, amount);

        emit CrossChainMinted(srcDomain, messageId, recipient, amount, totalSupply());
    }

    /**
     * @notice Burn tokens on this expansion chain to release on the Home Chain or mint on another peered chain.
     */
    function burnForBridge(
        uint64 dstDomain,
        bytes32 recipient,
        uint256 amount,
        bytes32 nonceId
    ) external whenNotPaused nonReentrant {
        require(supportedRemoteDomains[dstDomain], "SatelliteOFT: remote domain disabled");
        require(recipient != bytes32(0), "SatelliteOFT: zero recipient");
        require(amount > 0, "SatelliteOFT: zero amount");
        if (maxSingleTransfer > 0) {
            require(amount <= maxSingleTransfer, "SatelliteOFT: exceeds single transfer cap");
        }

        _burn(msg.sender, amount);

        emit CrossChainBurned(dstDomain, msg.sender, recipient, amount, totalSupply(), nonceId);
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
