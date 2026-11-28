/**
 * Copyright 2026 Dotori Tools
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 */

import { getRedisConfig, readJsonBody } from './_lib/redis.js';
import {
  verifyAdminRequest,
  setAdminCookie,
  clearAdminCookie,
  verifyAdminPassword,
  saveAdminPasswordHash,
  verifyGoogleIdToken,
} from './_lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const session = verifyAdminRequest(req);
    return res.status(200).json({
      storageConfigured: Boolean(getRedisConfig()),
      isAdmin: Boolean(session),
      adminUser: session
        ? {
            id: session.id || 'admin_master',
            name: session.name || '관리자 (Admin)',
            email: session.email || 'admin@dotori-flow',
            role: session.role || 'Master Admin',
            authProvider: session.authProvider || 'password',
            isAdmin: true,
          }
        : null,
    });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const body = await readJsonBody(req);
    const action = body.action;

    if (action === 'logout') {
      clearAdminCookie(req, res);
      return res.status(200).json({ ok: true, isAdmin: false });
    }

    if (action === 'login-password') {
      const ok = await verifyAdminPassword(body.password);
      if (!ok) {
        return res.status(401).json({
          ok: false,
          error: '관리자 비밀번호가 올바르지 않습니다.',
        });
      }

      const adminUser = {
        id: 'admin_master',
        name: '관리자 (Admin)',
        email: 'admin@dotori-flow',
        picture: 'https://api.dicebear.com/7.x/bottts/svg?seed=admin-master',
        role: 'Master Admin',
        authProvider: 'password',
        isAdmin: true,
      };
      setAdminCookie(req, res, adminUser);
      return res.status(200).json({ ok: true, isAdmin: true, user: adminUser });
    }

    if (action === 'google-oauth') {
      const verified = await verifyGoogleIdToken(body.credential);
      if (!verified) {
        return res.status(401).json({
          ok: false,
          error: '유효하지 않은 Google 인증 토큰입니다.',
        });
      }

      const user = {
        id: verified.sub || `google_${Date.now()}`,
        name: verified.name,
        email: verified.email,
        picture:
          verified.picture ||
          `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(verified.email)}`,
        role: verified.isAdmin ? 'Admin' : 'Member',
        authProvider: 'google',
        isAdmin: verified.isAdmin,
      };

      if (verified.isAdmin) {
        setAdminCookie(req, res, user);
      } else {
        clearAdminCookie(req, res);
      }
      return res.status(200).json({ ok: true, isAdmin: verified.isAdmin, user });
    }

    if (action === 'change-password') {
      const session = verifyAdminRequest(req);
      if (!session) {
        return res.status(401).json({
          ok: false,
          error: '관리자 인증 세션이 필요합니다.',
        });
      }
      const newPassword = body.newPassword;
      if (typeof newPassword !== 'string' || newPassword.length < 4) {
        return res.status(400).json({
          ok: false,
          error: '비밀번호는 최소 4자리 이상이어야 합니다.',
        });
      }
      const savedToRedis = await saveAdminPasswordHash(newPassword);
      if (!savedToRedis) {
        return res.status(503).json({
          ok: false,
          error: '서버 저장소(Redis)가 연결되지 않았습니다.',
        });
      }
      return res.status(200).json({
        ok: true,
        message: '관리자 비밀번호가 안전하게 변경되었습니다.',
      });
    }

    return res.status(400).json({ error: 'Unknown auth action' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal Server Error' });
  }
}
