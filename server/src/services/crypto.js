import crypto from 'node:crypto';
import { config } from '../config.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96 bits for GCM

// Generate 32-byte key from JWT_SECRET or ENCRYPTION_KEY
function getKey() {
  const secret = process.env.ENCRYPTION_KEY || config.jwtSecret || 'leadsathi-default-secret-key-32b';
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypt sensitive tokens (Meta access token, API keys, etc.) at rest
 * Format: iv:authTag:encryptedData (Hex encoded)
 */
export function encryptToken(plainText) {
  if (!plainText || typeof plainText !== 'string') return plainText;
  // If already encrypted, return as is
  if (plainText.startsWith('enc::')) return plainText;

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv);

  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  return `enc::${iv.toString('hex')}:${authTag}:${encrypted}`;
}

/**
 * Decrypt tokens securely when reading from DB
 */
export function decryptToken(cipherText) {
  if (!cipherText || typeof cipherText !== 'string') return cipherText;
  if (!cipherText.startsWith('enc::')) return cipherText; // Plain text fallback

  try {
    const parts = cipherText.replace('enc::', '').split(':');
    if (parts.length !== 3) return cipherText;

    const [ivHex, authTagHex, encryptedHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');

    const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv);
    decipher.setAuthTag(authTag);

    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    console.error('[crypto] Token decryption failed:', err.message);
    return null;
  }
}
