// POST /api/login  登录
import { hashPassword, json, randomHex, readJson, sessionCookie, SESSION_MAX_AGE } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  if (!username || !password) return json({ error: '请输入用户名和密码' }, 400);

  const user = await env.DB.prepare(
    'SELECT id, username, display_name, role, password_hash, salt, active FROM users WHERE username = ?'
  )
    .bind(username)
    .first();

  // 用户名不存在和密码错误返回同一句话，避免别人试探哪些账号存在
  if (!user) return json({ error: '用户名或密码不正确' }, 401);
  if (!user.active) return json({ error: '账号已被停用，请联系管理员' }, 403);

  const hash = await hashPassword(password, user.salt);
  if (hash !== user.password_hash) return json({ error: '用户名或密码不正确' }, 401);

  const now = Date.now();
  const token = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(token, user.id, now + SESSION_MAX_AGE * 1000, now)
    .run();

  // 顺手清理该用户过期的旧会话，避免表越积越大
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(user.id, now).run();

  return json(
    {
      ok: true,
      user: { id: user.id, username: user.username, display_name: user.display_name, role: user.role },
    },
    200,
    { 'set-cookie': sessionCookie(token) }
  );
}
