/**
 * Copyright 2026 Dotori Tools
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 */

// Google Authentication & Reporter Profile Management for Dotori Flow

export const STORAGE_KEY_GOOGLE_USER = 'dotori_flow_google_user_v1';

// Quick Select Demo Profile (Member only - NEVER grant Admin from a demo preset)
export const PRESET_GOOGLE_ACCOUNTS = [
  {
    id: 'demo_member',
    name: '일반 사용자 (Member Demo)',
    email: 'member@example.com',
    picture: 'https://api.dicebear.com/7.x/bottts/svg?seed=member-demo',
    role: 'Member',
    isAdmin: false,
    description: '버그 리포트 작성 및 일반 협업 체험용 프로필'
  }
];

/**
 * Retrieve saved user profile from LocalStorage.
 * Admin privileges are NEVER trusted from LocalStorage; verified server session governs Admin access.
 */
export function getStoredGoogleUser() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_GOOGLE_USER);
    if (!raw) return null;
    const user = JSON.parse(raw);
    if (user && user.email) {
      return {
        ...user,
        isAdmin: false
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Persist non-privileged user profile in LocalStorage.
 */
export function saveStoredGoogleUser(user) {
  if (!user) return null;
  const sanitized = {
    ...user,
    isAdmin: Boolean(user.isAdmin && user.verifiedByServer),
    loggedInAt: new Date().toISOString()
  };
  localStorage.setItem(STORAGE_KEY_GOOGLE_USER, JSON.stringify({
    ...sanitized,
    // Never persist self-asserted isAdmin in localStorage
    isAdmin: false,
    verifiedByServer: undefined
  }));
  return sanitized;
}

/**
 * Remove stored Google user
 */
export function removeStoredGoogleUser() {
  localStorage.removeItem(STORAGE_KEY_GOOGLE_USER);
}
