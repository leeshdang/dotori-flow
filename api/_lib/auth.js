/**
 * Copyright 2026 Dotori Tools
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 */

import crypto from 'node:crypto';
import { getRedisConfig, redisCommand } from './redis.js';

export const ADMIN_COOKIE_NAME = 'dotori_flow_admin_session';
const ADMIN_PASS_HASH_KEY = 'dotori_flow:admin_pass_hash';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSigningSecret() {
  return (
    process.env.AUTH_SESSION_SECRET ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    process.env.ADMIN_PASSWORD ||
    'dotori-flow-local-dev-secret'
  );
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  return Buffer.from(b64 + pad, 'base64');
}

export function signAdminSession(payload) {
  const body = toBase64Url(
    JSON.stringify({
      ...payload,
      exp: Date.now() + SESSION_TTL_SECONDS * 1000,
    })
  );
  const sig = toBase64Url(
    crypto.createHmac('sha256', getSigningSecret()).update(body).digest()
  );
  return `${body}.${sig}`;
}

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

export function verifyAdminRequest(req) {
  try {
    const cookies = parseCookies(req.headers?.cookie);
    const token = cookies[ADMIN_COOKIE_NAME];
    if (!token || !token.includes('.')) return null;

    const [body, sig] = token.split('.');
    if (!body || !sig) return null;

    const expectedSig = toBase64Url(
      crypto.createHmac('sha256', getSigningSecret()).update(body).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const decoded = JSON.parse(fromBase64Url(body).toString('utf8'));
    if (!decoded || !decoded.isAdmin || !decoded.exp || decoded.exp <= Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function setAdminCookie(req, res, payload) {
  const token = signAdminSession(payload);
  const isHttps =
    req.headers?.['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearAdminCookie(req, res) {
  const isHttps =
    req.headers?.['x-forwarded-proto'] === 'https' || process.env.VERCEL === '1';
  const parts = [
    `${ADMIN_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyHashedPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export async function verifyAdminPassword(password) {
  if (typeof password !== 'string' || !password) return false;

  if (getRedisConfig()) {
    try {
      const storedHash = await redisCommand('GET', ADMIN_PASS_HASH_KEY);
      if (storedHash && typeof storedHash === 'string') {
        return verifyHashedPassword(password, storedHash);
      }
    } catch {
      // Fall through to env check
    }
  }

  const configured = process.env.ADMIN_PASSWORD || 'admin1234';
  const a = Buffer.from(password);
  const b = Buffer.from(configured);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function saveAdminPasswordHash(newPassword) {
  const hashed = hashPassword(newPassword);
  if (!getRedisConfig()) {
    return false;
  }
  await redisCommand('SET', ADMIN_PASS_HASH_KEY, hashed);
  return true;
}

export function isServerAdminEmail(email) {
  if (!email) return false;
  const raw = process.env.ADMIN_EMAILS || process.env.VITE_ADMIN_EMAILS || '';
  const list = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(String(email).trim().toLowerCase());
}

export async function verifyGoogleIdToken(credential) {
  if (!credential || typeof credential !== 'string') return null;

  const verifyUrl = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`;
  const resp = await fetch(verifyUrl);
  if (!resp.ok) return null;

  const data = await resp.json();
  if (!data || !data.email) return null;
  if (data.email_verified !== 'true' && data.email_verified !== true) return null;

  const expectedClientId = process.env.VITE_GOOGLE_CLIENT_ID || '';
  if (
    expectedClientId &&
    !expectedClientId.includes('sampleclientid') &&
    data.aud !== expectedClientId
  ) {
    return null;
  }

  return {
    sub: data.sub,
    email: data.email,
    name: data.name || data.email.split('@')[0],
    picture: data.picture || '',
    isAdmin: isServerAdminEmail(data.email),
  };
}
