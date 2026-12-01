// ============================================================
// 后端公共工具：响应格式、密码哈希、Cookie 读写
// 这个文件被其它接口文件 import，本身不对外提供接口
// ============================================================

// PBKDF2 迭代次数。免费版 Worker 单次请求 CPU 时间有限，不要盲目调高到 10 万。
const ITERATIONS = 25000;

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function bytesToHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(str) {
  const out = new Uint8Array(str.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(str.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function randomHex(byteLength = 16) {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

// 把密码变成不可逆的哈希：同样的密码 + 同样的盐 → 同样的结果，但反推不出原密码
export async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    256
  );
  return bytesToHex(bits);
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function readCookie(request, name) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) === name) return trimmed.slice(eq + 1);
  }
  return null;
}

export const SESSION_MAX_AGE = 7 * 24 * 3600; // 秒，登录有效期 7 天

export function sessionCookie(token, maxAge = SESSION_MAX_AGE) {
  return `sid=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearCookie() {
  return 'sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

// 未登录时直接返回 401，登录了返回 null
export function requireLogin(context) {
  if (!context || !context.data || !context.data.user) {
    return json({ error: '未登录或登录已过期，请重新登录' }, 401);
  }
  return null;
}

// 判断答案是否等价：忽略大小写、空格、顺序（"B,A" 与 "ab" 都算一样）
export function normalizeAnswer(choice) {
  return String(choice || '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .split('')
    .sort()
    .join('');
}

// 下发题目时去掉答案和解析，防止用户按 F12 直接看答案
export function publicQuestion(row) {
  let options = [];
  try {
    options = JSON.parse(row.options || '[]');
  } catch {
    options = [];
  }
  return {
    id: row.id,
    type: row.type,
    stem: row.stem,
    options,
    category: row.category || '',
    difficulty: row.difficulty || 1,
  };
}
