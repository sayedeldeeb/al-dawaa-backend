/**
 * TOTP (Time-based One-Time Password) Service
 * speakeasy — RFC 6238 TOTP for Admin 2FA
 */
import speakeasy from 'speakeasy';
import QRCode from 'qrcode';
import { readDB, writeDB } from '../data/db';
import { securityLog } from '../utils/logger';

const ISSUER = process.env.TOTP_ISSUER || 'ALDawaaAnalytics';

interface TOTPSetup { secret: string; otpauth: string; qrDataUrl: string; }

export async function generateTOTPSecret(username: string): Promise<TOTPSetup> {
  const secretObj = speakeasy.generateSecret({ length: 32, name: `${ISSUER}:${username}`, issuer: ISSUER });
  const otpauth = secretObj.otpauth_url || '';
  const qrDataUrl = await QRCode.toDataURL(otpauth);
  return { secret: secretObj.base32, otpauth, qrDataUrl };
}

export function verifyTOTP(username: string, token: string): boolean {
  const users: any[] = readDB('users.json');
  const user = users.find((u: any) => u.username === username);
  if (!user?.totpSecret) return false;
  try {
    const isValid = speakeasy.totp.verify({
      secret: user.totpSecret,
      encoding: 'base32',
      token,
      window: 1,  // ±30 second tolerance
    });
    if (!isValid) securityLog('TOTP_FAILURE', { username });
    return isValid;
  } catch { return false; }
}

export function enableTOTP(userId: string, secret: string, verifyToken: string): boolean {
  try {
    const isValid = speakeasy.totp.verify({ secret, encoding: 'base32', token: verifyToken, window: 1 });
    if (!isValid) return false;
    const users: any[] = readDB('users.json');
    const idx = users.findIndex((u: any) => u.id === userId);
    if (idx === -1) return false;
    users[idx].totpSecret = secret;
    users[idx].totpEnabled = true;
    users[idx].totpEnabledAt = new Date().toISOString();
    writeDB('users.json', users);
    return true;
  } catch { return false; }
}

export function disableTOTP(userId: string): void {
  const users: any[] = readDB('users.json');
  const idx = users.findIndex((u: any) => u.id === userId);
  if (idx === -1) return;
  delete users[idx].totpSecret;
  users[idx].totpEnabled = false;
  writeDB('users.json', users);
  securityLog('TOTP_DISABLED', { userId });
}

export function hasTOTPEnabled(username: string): boolean {
  const users: any[] = readDB('users.json');
  const user = users.find((u: any) => u.username === username);
  return !!(user?.totpEnabled && user?.totpSecret);
}
