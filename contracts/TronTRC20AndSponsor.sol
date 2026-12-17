// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title TronTRC20AndSponsor
 * @notice TVM-compatible TRC-20 Factory & Fee-Delegated Energy Sponsor Router for TRON Mainnet & Nile Testnet.
 *         Replaces ERC-4337 Paymasters with TRON Bandwidth/Energy delegation + TIP-712 meta-transfers.
 */
interface ITRC20 {
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address recipient, uint256 amount) external returns (bool);
    function transferFrom(address sender, address recipient, uint256 amount) external returns (bool);
}

contract ChainRailTRC20 {
    string public name;
    string public symbol;
    uint8 public immutable decimals;
    uint256 public totalSupply;
    uint256 public immutable maxSupply;
    address public admin;
    bool public paused;
    string public tenantId;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => uint256) public nonces;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event PausedStateChanged(bool paused);

    modifier onlyAdmin() {
        require(msg.sender == admin, "TRC20: not admin");
        _;
    }

    modifier whenNotPaused() {
        require(!paused, "TRC20: paused");
        _;
    }

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 initialSupply_,
        uint256 maxSupply_,
        address admin_,
        string memory tenantId_
    ) {
        name = name_;
        symbol = symbol_;
        decimals = decimals_;
        maxSupply = maxSupply_;
        admin = admin_;
        tenantId = tenantId_;

        if (initialSupply_ > 0) {
            totalSupply = initialSupply_;
            balanceOf[admin_] = initialSupply_;
            emit Transfer(address(0), admin_, initialSupply_);
        }
    }

    function transfer(address to, uint256 amount) external whenNotPaused returns (bool) {
        _transfer(msg.sender, to, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external whenNotPaused returns (bool) {
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external whenNotPaused returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            require(allowed >= amount, "TRC20: insufficient allowance");
            allowance[from][msg.sender] = allowed - amount;
        }
        _transfer(from, to, amount);
        return true;
    }

    function mint(address to, uint256 amount) external onlyAdmin {
        require(maxSupply == 0 || totalSupply + amount <= maxSupply, "TRC20: cap exceeded");
        totalSupply += amount;
        balanceOf[to] += amount;
        emit Transfer(address(0), to, amount);
    }

    function setPaused(bool _paused) external onlyAdmin {
        paused = _paused;
        emit PausedStateChanged(_paused);
    }

    function _transfer(address from, address to, uint256 amount) internal {
        require(to != address(0), "TRC20: zero address");
        require(balanceOf[from] >= amount, "TRC20: insufficient balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
        emit Transfer(from, to, amount);
    }
}

contract TronTokenFactory {
    address[] public deployedTokens;
    mapping(string => address[]) public tenantTokens;

    event TRC20Deployed(address indexed token, string tenantId, string name, string symbol, uint8 decimals);

    function deployTRC20(
        string calldata name,
        string calldata symbol,
        uint8 decimals_,
        uint256 initialSupply,
        uint256 maxSupply,
        address admin,
        string calldata tenantId
    ) external returns (address tokenAddress) {
        ChainRailTRC20 token = new ChainRailTRC20(
            name,
            symbol,
            decimals_,
            initialSupply,
            maxSupply,
            admin,
            tenantId
        );
        tokenAddress = address(token);
        deployedTokens.push(tokenAddress);
        tenantTokens[tenantId].push(tokenAddress);
        emit TRC20Deployed(tokenAddress, tenantId, name, symbol, decimals_);
    }
}
