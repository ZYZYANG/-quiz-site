// POST /api/register  员工注册
// 第一个注册的账号自动成为管理员；之后想加管理员需要填「管理员注册码」
import { hashPassword, json, randomHex, readJson, sessionCookie, SESSION_MAX_AGE } from './_lib.js';

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const displayName = String(body.display_name || '').trim() || username;
  const adminCode = String(body.admin_code || '').trim();

  if (!USERNAME_RE.test(username)) {
    return json({ error: '用户名只能是 3-20 位字母、数字或下划线' }, 400);
  }
  if (password.length < 6 || password.length > 72) {
    return json({ error: '密码长度需要 6-72 位' }, 400);
  }

  const exists = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
  if (exists) return json({ error: '这个用户名已经被注册了' }, 409);

  const countRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  const isFirstUser = !countRow || !countRow.n || countRow.n === 0;

  let role = 'user';
  if (isFirstUser) {
    role = 'admin';
  } else if (env.ADMIN_SETUP_CODE && adminCode && adminCode === env.ADMIN_SETUP_CODE) {
    role = 'admin';
  } else if (adminCode) {
    return json({ error: '管理员注册码不正确' }, 403);
  }

  const salt = randomHex(16);
  const passwordHash = await hashPassword(password, salt);
  const now = Date.now();

  const info = await env.DB.prepare(
    `INSERT INTO users (username, display_name, password_hash, salt, role, active, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`
  )
    .bind(username, displayName, passwordHash, salt, role, now)
    .run();

  const userId = Number(info.meta.last_row_id);
  const token = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(token, userId, now + SESSION_MAX_AGE * 1000, now)
    .run();

  return json(
    { ok: true, user: { id: userId, username, display_name: displayName, role } },
    200,
    { 'set-cookie': sessionCookie(token) }
  );
}
