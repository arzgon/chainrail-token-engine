// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title SponsorRelayerVault
 * @notice Custom in-house Meta-Transaction Relayer & Tenant Gas Tank replacing external ERC-4337 Paymasters.
 *         End-users sign zero-gas EIP-712 ForwardRequests off-chain; ChainRail's Relayer executes them
 *         on Polygon/Base/Arbitrum and accounts gas reimbursement against the tenant's Sponsor Tank.
 */
contract SponsorRelayerVault is EIP712, ReentrancyGuard, Ownable {
    using ECDSA for bytes32;

    struct ForwardRequest {
        address from;
        address to;
        uint256 value;
        uint256 gas;
        uint256 nonce;
        uint48 deadline;
        string tenantId;
        bytes data;
    }

    bytes32 private constant FORWARD_TYPEHASH = keccak256(
        "ForwardRequest(address from,address to,uint256 value,uint256 gas,uint256 nonce,uint48 deadline,string tenantId,bytes data)"
    );

    mapping(address => uint256) public nonces;
    mapping(string => uint256) public tenantGasTanks; // Native gas deposited per tenant
    mapping(address => bool) public authorizedRelayers;

    event RelayerUpdated(address indexed relayer, bool allowed);
    event TenantTankFunded(string indexed tenantId, address indexed funder, uint256 amount);
    event MetaTxExecuted(
        string indexed tenantId,
        address indexed from,
        address indexed to,
        uint256 gasUsedWei,
        bool success
    );

    constructor(address initialOwner)
        EIP712("ChainRailSponsorRelayer", "1")
        Ownable(initialOwner)
    {
        authorizedRelayers[initialOwner] = true;
    }

    function setRelayer(address relayer, bool allowed) external onlyOwner {
        authorizedRelayers[relayer] = allowed;
        emit RelayerUpdated(relayer, allowed);
    }

    function fundTenantTank(string calldata tenantId) external payable {
        require(msg.value > 0, "Relayer: zero deposit");
        tenantGasTanks[tenantId] += msg.value;
        emit TenantTankFunded(tenantId, msg.sender, msg.value);
    }

    function verify(ForwardRequest calldata req, bytes calldata signature) public view returns (bool) {
        bytes32 structHash = keccak256(
            abi.encode(
                FORWARD_TYPEHASH,
                req.from,
                req.to,
                req.value,
                req.gas,
                req.nonce,
                req.deadline,
                keccak256(bytes(req.tenantId)),
                keccak256(req.data)
            )
        );
        address signer = _hashTypedDataV4(structHash).recover(signature);
        return nonces[req.from] == req.nonce && req.deadline >= block.timestamp && signer == req.from;
    }

    function executeMetaTx(
        ForwardRequest calldata req,
        bytes calldata signature
    ) external nonReentrant returns (bool success, bytes memory returnData) {
        require(authorizedRelayers[msg.sender], "Relayer: unauthorized");
        require(verify(req, signature), "Relayer: invalid signature or nonce");
        require(tenantGasTanks[req.tenantId] > 0, "Relayer: empty tenant gas tank");

        uint256 startGas = gasleft();
        nonces[req.from] = req.nonce + 1;

        // Append EIP-2771 sender address to calldata
        (success, returnData) = req.to.call{gas: req.gas, value: req.value}(
            abi.encodePacked(req.data, req.from)
        );

        uint256 gasSpentWei = (startGas - gasleft() + 21_000) * tx.gasprice;
        uint256 reimburse = gasSpentWei <= tenantGasTanks[req.tenantId]
            ? gasSpentWei
            : tenantGasTanks[req.tenantId];

        if (reimburse > 0) {
            tenantGasTanks[req.tenantId] -= reimburse;
            (bool paid, ) = msg.sender.call{value: reimburse}("");
            require(paid, "Relayer: reimbursement failed");
        }

        emit MetaTxExecuted(req.tenantId, req.from, req.to, reimburse, success);
    }
}
