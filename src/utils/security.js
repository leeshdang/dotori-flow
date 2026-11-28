/**
 * Copyright 2026 Dotori Tools
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 */

// 보안 및 무결성 검증 유틸리티

const ADMIN_STORAGE_KEY = 'dotori_flow_admin_auth_v1';

export function sanitizeInput(value) {
  if (typeof value === 'string') {
    return value.trim();
  }
  return value;
}

export async function loginAdminWithPassword(password) {
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login-password', password }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (res.ok && data?.ok) {
        return { success: true, user: data.user, isAdmin: true };
      }
      return { success: false, message: data?.error || '비밀번호가 올바르지 않습니다.' };
    }
  } catch {
    // Only allow local fallback during offline Vite dev without serverless API
  }

  if (import.meta.env?.DEV) {
    const saved = localStorage.getItem(ADMIN_STORAGE_KEY) || 'admin1234';
    if (password === saved) {
      return {
        success: true,
        isAdmin: true,
        user: {
          id: 'admin_master',
          name: '관리자 (Admin)',
          email: 'admin@dotori-flow',
          role: 'Master Admin',
          authProvider: 'password',
          isAdmin: true,
        },
      };
    }
  }

  return { success: false, message: '비밀번호가 올바르지 않거나 서버 인증에 실패했습니다.' };
}

export async function verifyGoogleCredentialWithServer(credential) {
  const res = await fetch('/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'google-oauth', credential }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Google 인증 검증에 실패했습니다.');
  }
  return data;
}

export async function updateAdminPassword(newPassword) {
  if (!newPassword || newPassword.length < 4) {
    return { success: false, message: '비밀번호는 최소 4자리 이상이어야 합니다.' };
  }

  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'change-password', newPassword }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = await res.json();
      if (res.ok && data?.ok) {
        return { success: true, message: data.message || '관리자 비밀번호가 안전하게 변경되었습니다.' };
      }
      return { success: false, message: data?.error || '비밀번호 변경에 실패했습니다.' };
    }
  } catch {
    // Fall through only in offline dev
  }

  if (import.meta.env?.DEV) {
    localStorage.setItem(ADMIN_STORAGE_KEY, newPassword);
    return { success: true, message: '관리자 비밀번호가 로컬에 저장되었습니다.' };
  }

  return { success: false, message: '서버 연결 오류로 비밀번호를 변경할 수 없습니다.' };
}

export function validateTicketIntegrity(payload, fields) {
  if (!payload || typeof payload !== 'object') {
    return {
      isValid: false,
      error: '비정상적인 티켓 데이터 구조입니다.'
    };
  }

  const activeFields = fields.filter(f => f.isEnabled);
  const mandatoryFields = activeFields.filter(f => f.isMandatory);

  const missingFields = [];

  for (const field of mandatoryFields) {
    const rawVal = payload[field.id];
    const val = sanitizeInput(rawVal);

    if (val === undefined || val === null || val === '') {
      missingFields.push(field.name);
    }
  }

  if (missingFields.length > 0) {
    return {
      isValid: false,
      error: `[보안 차단] 필수 입력 항목(${missingFields.join(', ')})이 누락되었습니다. 데이터를 저장할 수 없습니다.`
    };
  }

  for (const field of activeFields) {
    const val = payload[field.id];
    if (val !== undefined && val !== null && val !== '') {
      if (field.type === 'number') {
        const num = Number(val);
        if (isNaN(num)) {
          return {
            isValid: false,
            error: `'${field.name}' 필드에는 유효한 숫자만 입력할 수 있습니다.`
          };
        }
      }
      if (field.type === 'date') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          return {
            isValid: false,
            error: `'${field.name}' 필드의 날짜 형식이 올바르지 않습니다.`
          };
        }
      }
    }
  }

  return { isValid: true };
}
