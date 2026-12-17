// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title EscrowSettlementRouter
 * @notice Modular non-custodial escrow vault & EIP-712 verified settlement router.
 *         External apps (betting engines, tournaments, marketplaces) lock Factory ERC-20 tokens
 *         and release payouts only when presented with a valid EIP-712 backend signature.
 */
contract EscrowSettlementRouter is EIP712, ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    bytes32 public constant SETTLEMENT_TYPEHASH = keccak256(
        "EscrowSettlement(bytes32 escrowId,address token,address recipient,uint256 amount,uint256 nonce,uint256 deadline)"
    );

    enum EscrowStatus {
        NONE,
        LOCKED,
        SETTLED,
        REFUNDED
    }

    struct EscrowPosition {
        bytes32 escrowId;
        string tenantId;
        address token;
        address depositor;
        address verifierSigner;
        uint256 amount;
        uint64 expiresAt;
        EscrowStatus status;
    }

    mapping(bytes32 => EscrowPosition) public escrows;
    mapping(address => uint256) public signerNonces;
    mapping(string => address) public tenantSigners;

    event TenantSignerUpdated(string indexed tenantId, address indexed signer);
    event EscrowLocked(
        bytes32 indexed escrowId,
        string tenantId,
        address indexed token,
        address indexed depositor,
        uint256 amount,
        uint64 expiresAt
    );
    event EscrowSettled(
        bytes32 indexed escrowId,
        address indexed token,
        address indexed recipient,
        uint256 amount,
        address signer
    );
    event EscrowRefunded(bytes32 indexed escrowId, address indexed depositor, uint256 amount);

    constructor(address initialOwner)
        EIP712("ChainRailEscrowRouter", "1")
        Ownable(initialOwner)
    {}

    function setTenantSigner(string calldata tenantId, address signer) external onlyOwner {
        require(signer != address(0), "Escrow: zero signer");
        tenantSigners[tenantId] = signer;
        emit TenantSignerUpdated(tenantId, signer);
    }

    /**
     * @notice Lock ERC-20 tokens into non-custodial escrow for an external app session.
     */
    function lockFunds(
        bytes32 escrowId,
        string calldata tenantId,
        address token,
        uint256 amount,
        uint64 durationSeconds
    ) external nonReentrant {
        require(escrows[escrowId].status == EscrowStatus.NONE, "Escrow: already exists");
        require(amount > 0, "Escrow: zero amount");
        address verifier = tenantSigners[tenantId];
        require(verifier != address(0), "Escrow: tenant signer unset");

        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);

        uint64 expiresAt = uint64(block.timestamp) + durationSeconds;
        escrows[escrowId] = EscrowPosition({
            escrowId: escrowId,
            tenantId: tenantId,
            token: token,
            depositor: msg.sender,
            verifierSigner: verifier,
            amount: amount,
            expiresAt: expiresAt,
            status: EscrowStatus.LOCKED
        });

        emit EscrowLocked(escrowId, tenantId, token, msg.sender, amount, expiresAt);
    }

    /**
     * @notice Release locked escrow funds to a winner/recipient upon verified EIP-712 signature.
     */
    function settleEscrow(
        bytes32 escrowId,
        address recipient,
        uint256 payoutAmount,
        uint256 nonce,
        uint256 deadline,
        bytes calldata signature
    ) external nonReentrant {
        EscrowPosition storage pos = escrows[escrowId];
        require(pos.status == EscrowStatus.LOCKED, "Escrow: not locked");
        require(block.timestamp <= deadline, "Escrow: signature expired");
        require(recipient != address(0), "Escrow: zero recipient");
        require(payoutAmount <= pos.amount, "Escrow: exceeds locked amount");
        require(nonce == signerNonces[pos.verifierSigner], "Escrow: invalid nonce");

        bytes32 structHash = keccak256(
            abi.encode(SETTLEMENT_TYPEHASH, escrowId, pos.token, recipient, payoutAmount, nonce, deadline)
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        address recovered = ECDSA.recover(digest, signature);
        require(recovered == pos.verifierSigner, "Escrow: invalid EIP-712 signature");

        signerNonces[pos.verifierSigner] = nonce + 1;
        pos.status = EscrowStatus.SETTLED;

        IERC20(pos.token).safeTransfer(recipient, payoutAmount);

        uint256 remainder = pos.amount - payoutAmount;
        if (remainder > 0) {
            IERC20(pos.token).safeTransfer(pos.depositor, remainder);
        }

        emit EscrowSettled(escrowId, pos.token, recipient, payoutAmount, recovered);
    }

    /**
     * @notice Allow depositor to reclaim funds if settlement deadline passed without resolution.
     */
    function refundExpired(bytes32 escrowId) external nonReentrant {
        EscrowPosition storage pos = escrows[escrowId];
        require(pos.status == EscrowStatus.LOCKED, "Escrow: not locked");
        require(block.timestamp > pos.expiresAt, "Escrow: not expired");
        require(msg.sender == pos.depositor, "Escrow: only depositor");

        pos.status = EscrowStatus.REFUNDED;
        IERC20(pos.token).safeTransfer(pos.depositor, pos.amount);

        emit EscrowRefunded(escrowId, pos.depositor, pos.amount);
    }
}
