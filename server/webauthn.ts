import crypto from 'node:crypto';

export type SupportedPasskeyAlg = 'ES256' | 'RS256' | 'EdDSA';

export interface VerifiedPasskeyRegistration {
  credentialId: string;
  publicKeySpkiPem: string;
  algorithm: SupportedPasskeyAlg;
  signCount: number;
}

export interface VerifiedPasskeyAssertion {
  newSignCount: number;
}

export function base64UrlEncode(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(input: string): Buffer {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (clean.length % 4)) % 4;
  return Buffer.from(clean + '='.repeat(padLen), 'base64');
}

function sha256(data: Buffer | string): Buffer {
  return crypto.createHash('sha256').update(data).digest();
}

// Minimal RFC 8949 CBOR decoder covering WebAuthn attestation objects & COSE keys
function decodeCborAt(buf: Buffer, offset: number): { value: unknown; nextOffset: number } {
  if (offset >= buf.length) throw new Error('Unexpected end of CBOR data.');
  const initial = buf[offset];
  const major = initial >> 5;
  const info = initial & 0x1f;
  let pos = offset + 1;

  const readUint = (addInfo: number): number => {
    if (addInfo < 24) return addInfo;
    if (addInfo === 24) {
      if (pos + 1 > buf.length) throw new Error('Truncated CBOR uint8.');
      const v = buf[pos];
      pos += 1;
      return v;
    }
    if (addInfo === 25) {
      if (pos + 2 > buf.length) throw new Error('Truncated CBOR uint16.');
      const v = buf.readUInt16BE(pos);
      pos += 2;
      return v;
    }
    if (addInfo === 26) {
      if (pos + 4 > buf.length) throw new Error('Truncated CBOR uint32.');
      const v = buf.readUInt32BE(pos);
      pos += 4;
      return v;
    }
    throw new Error('Unsupported CBOR integer width.');
  };

  if (major === 0) {
    return { value: readUint(info), nextOffset: pos };
  }
  if (major === 1) {
    return { value: -1 - readUint(info), nextOffset: pos };
  }
  if (major === 2) {
    const len = readUint(info);
    if (pos + len > buf.length) throw new Error('Truncated CBOR byte string.');
    const slice = buf.subarray(pos, pos + len);
    return { value: Buffer.from(slice), nextOffset: pos + len };
  }
  if (major === 3) {
    const len = readUint(info);
    if (pos + len > buf.length) throw new Error('Truncated CBOR text string.');
    const str = buf.subarray(pos, pos + len).toString('utf8');
    return { value: str, nextOffset: pos + len };
  }
  if (major === 4) {
    const len = readUint(info);
    const arr: unknown[] = [];
    for (let i = 0; i < len; i++) {
      const item = decodeCborAt(buf, pos);
      arr.push(item.value);
      pos = item.nextOffset;
    }
    return { value: arr, nextOffset: pos };
  }
  if (major === 5) {
    const len = readUint(info);
    const map = new Map<unknown, unknown>();
    for (let i = 0; i < len; i++) {
      const k = decodeCborAt(buf, pos);
      pos = k.nextOffset;
      const v = decodeCborAt(buf, pos);
      pos = v.nextOffset;
      map.set(k.value, v.value);
    }
    return { value: map, nextOffset: pos };
  }
  if (major === 7) {
    if (info === 20) return { value: false, nextOffset: pos };
    if (info === 21) return { value: true, nextOffset: pos };
    if (info === 22) return { value: null, nextOffset: pos };
    return { value: undefined, nextOffset: pos };
  }
  throw new Error(`Unsupported CBOR major type: ${major}`);
}

function encodeDerLength(len: number): Buffer {
  if (len < 128) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function wrapAsn1(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeDerLength(content.length), content]);
}

function coseKeyToSpkiPem(cose: Map<unknown, unknown>): {
  pem: string;
  algorithm: SupportedPasskeyAlg;
} {
  const kty = cose.get(1);
  const alg = cose.get(3);

  // EC2 P-256 (ES256)
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) {
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('Invalid ES256 passkey public key coordinates.');
    }
    const pubKey = Buffer.concat([Buffer.from([0x04]), x, y]);
    // OID 1.2.840.10045.2.1 (id-ecPublicKey) + OID 1.2.840.10045.3.1.7 (prime256v1)
    const algId = wrapAsn1(
      0x30,
      Buffer.concat([
        Buffer.from('06072a8648ce3d0201', 'hex'),
        Buffer.from('06082a8648ce3d030107', 'hex'),
      ])
    );
    const bitString = wrapAsn1(0x03, Buffer.concat([Buffer.from([0x00]), pubKey]));
    const spki = wrapAsn1(0x30, Buffer.concat([algId, bitString]));
    const pem = `-----BEGIN PUBLIC KEY-----\n${spki.toString('base64').match(/.{1,64}/g)?.join('\n') || ''}\n-----END PUBLIC KEY-----\n`;
    return { pem, algorithm: 'ES256' };
  }

  // RSA (RS256)
  if (kty === 3 && alg === -257) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e)) {
      throw new Error('Invalid RS256 passkey public key parameters.');
    }
    const keyObj = crypto.createPublicKey({
      key: {
        kty: 'RSA',
        n: base64UrlEncode(n),
        e: base64UrlEncode(e),
      },
      format: 'jwk',
    });
    return {
      pem: keyObj.export({ type: 'spki', format: 'pem' }).toString(),
      algorithm: 'RS256',
    };
  }

  // OKP Ed25519 (EdDSA)
  if (kty === 1 && alg === -8 && cose.get(-1) === 6) {
    const x = cose.get(-2);
    if (!Buffer.isBuffer(x) || x.length !== 32) {
      throw new Error('Invalid Ed25519 passkey public key.');
    }
    const keyObj = crypto.createPublicKey({
      key: {
        kty: 'OKP',
        crv: 'Ed25519',
        x: base64UrlEncode(x),
      },
      format: 'jwk',
    });
    return {
      pem: keyObj.export({ type: 'spki', format: 'pem' }).toString(),
      algorithm: 'EdDSA',
    };
  }

  throw new Error('Unsupported passkey algorithm. Use a device supporting ES256, RS256, or Ed25519.');
}

interface ParsedAuthData {
  rpIdHash: Buffer;
  userPresent: boolean;
  userVerified: boolean;
  signCount: number;
  credentialId?: Buffer;
  cosePublicKey?: Map<unknown, unknown>;
}

function parseAuthenticatorData(buf: Buffer): ParsedAuthData {
  if (buf.length < 37) {
    throw new Error('Invalid authenticator data length.');
  }
  const rpIdHash = buf.subarray(0, 32);
  const flags = buf[32];
  const signCount = buf.readUInt32BE(33);
  const userPresent = (flags & 0x01) !== 0;
  const userVerified = (flags & 0x04) !== 0;
  const hasAttestedData = (flags & 0x40) !== 0;

  const out: ParsedAuthData = { rpIdHash, userPresent, userVerified, signCount };

  if (hasAttestedData) {
    if (buf.length < 55) {
      throw new Error('Truncated attested credential data.');
    }
    const credIdLen = buf.readUInt16BE(53);
    const credStart = 55;
    const credEnd = credStart + credIdLen;
    if (credEnd > buf.length) {
      throw new Error('Truncated credential ID.');
    }
    out.credentialId = Buffer.from(buf.subarray(credStart, credEnd));
    const decodedKey = decodeCborAt(buf, credEnd);
    if (!(decodedKey.value instanceof Map)) {
      throw new Error('Invalid COSE public key format.');
    }
    out.cosePublicKey = decodedKey.value;
  }

  return out;
}

function validateClientData(
  clientDataJsonB64: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
  allowedOrigins: string[]
): Buffer {
  const clientDataBuf = base64UrlDecode(clientDataJsonB64);
  let parsed: { type?: string; challenge?: string; origin?: string };
  try {
    parsed = JSON.parse(clientDataBuf.toString('utf8'));
  } catch {
    throw new Error('Invalid WebAuthn clientDataJSON.');
  }
  if (parsed.type !== expectedType) {
    throw new Error('Unexpected WebAuthn ceremony type.');
  }
  if (!parsed.challenge || parsed.challenge !== expectedChallenge) {
    throw new Error('Passkey challenge mismatch or expired. Please try again.');
  }
  if (!parsed.origin || !allowedOrigins.includes(parsed.origin)) {
    throw new Error('Passkey origin verification failed.');
  }
  return clientDataBuf;
}

export function verifyPasskeyRegistration(input: {
  credentialId: string;
  clientDataJSON: string;
  attestationObject: string;
  expectedChallenge: string;
  expectedRpId: string;
  allowedOrigins: string[];
}): VerifiedPasskeyRegistration {
  validateClientData(
    input.clientDataJSON,
    'webauthn.create',
    input.expectedChallenge,
    input.allowedOrigins
  );
  const attBuf = base64UrlDecode(input.attestationObject);
  const decodedAtt = decodeCborAt(attBuf, 0).value;
  if (!(decodedAtt instanceof Map)) {
    throw new Error('Invalid WebAuthn attestationObject.');
  }
  const authDataRaw = decodedAtt.get('authData');
  if (!Buffer.isBuffer(authDataRaw)) {
    throw new Error('Missing authenticator data in attestation.');
  }
  const authData = parseAuthenticatorData(authDataRaw);
  const expectedRpHash = sha256(input.expectedRpId);
  if (!crypto.timingSafeEqual(authData.rpIdHash, expectedRpHash)) {
    throw new Error('Passkey RP ID mismatch.');
  }
  if (!authData.userPresent) {
    throw new Error('Passkey user presence check failed.');
  }
  if (!authData.credentialId || !authData.cosePublicKey) {
    throw new Error('Missing credential data in passkey registration.');
  }
  const credIdB64 = base64UrlEncode(authData.credentialId);
  if (input.credentialId && input.credentialId !== credIdB64) {
    throw new Error('Credential ID mismatch during passkey registration.');
  }
  const { pem, algorithm } = coseKeyToSpkiPem(authData.cosePublicKey);
  return {
    credentialId: credIdB64,
    publicKeySpkiPem: pem,
    algorithm,
    signCount: authData.signCount,
  };
}

export function verifyPasskeyAssertion(input: {
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
  expectedChallenge: string;
  expectedRpId: string;
  allowedOrigins: string[];
  storedPublicKeyPem: string;
  storedAlgorithm: SupportedPasskeyAlg;
  storedSignCount: number;
}): VerifiedPasskeyAssertion {
  const clientDataBuf = validateClientData(
    input.clientDataJSON,
    'webauthn.get',
    input.expectedChallenge,
    input.allowedOrigins
  );
  const authDataRaw = base64UrlDecode(input.authenticatorData);
  const authData = parseAuthenticatorData(authDataRaw);
  const expectedRpHash = sha256(input.expectedRpId);
  if (!crypto.timingSafeEqual(authData.rpIdHash, expectedRpHash)) {
    throw new Error('Passkey RP ID mismatch.');
  }
  if (!authData.userPresent) {
    throw new Error('Passkey user presence check failed.');
  }
  const signedData = Buffer.concat([authDataRaw, sha256(clientDataBuf)]);
  const sigBuf = base64UrlDecode(input.signature);
  const pubKey = crypto.createPublicKey(input.storedPublicKeyPem);
  const ok =
    input.storedAlgorithm === 'EdDSA'
      ? crypto.verify(null, signedData, pubKey, sigBuf)
      : crypto.verify('sha256', signedData, pubKey, sigBuf);
  if (!ok) {
    throw new Error('Invalid passkey cryptographic signature.');
  }
  if (input.storedSignCount > 0 || authData.signCount > 0) {
    if (authData.signCount <= input.storedSignCount) {
      throw new Error('Passkey sign counter check failed (possible cloned credential).');
    }
  }
  return { newSignCount: authData.signCount };
}
