// POST /api/password  修改自己的密码
// 请求：{ old_password: "旧密码", new_password: "新密码" }
// 改完之后清掉该用户全部登录态，需要重新登录（防止别人拿着旧会话继续用）
import {
  json,
  requireLogin,
  readJson,
  randomHex,
  hashPassword,
  clearCookie,
} from './_lib.js';

const MIN_LENGTH = 6;

export async function onRequestPost(context) {
  const denied = requireLogin(context);
  if (denied) return denied;

  const { request, env, data } = context;
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const oldPassword = String(body.old_password || '');
  const newPassword = String(body.new_password || '');

  if (!oldPassword) return json({ error: '请输入当前密码' }, 400);
  if (newPassword.length < MIN_LENGTH) {
    return json({ error: `新密码至少 ${MIN_LENGTH} 位` }, 400);
  }
  if (newPassword === oldPassword) {
    return json({ error: '新密码不能和当前密码相同' }, 400);
  }

  const user = await env.DB.prepare('SELECT id, password_hash, salt FROM users WHERE id = ?')
    .bind(data.user.id)
    .first();
  if (!user) return json({ error: '账号不存在' }, 404);

  const oldHash = await hashPassword(oldPassword, user.salt);
  if (oldHash !== user.password_hash) return json({ error: '当前密码不正确' }, 400);

  const salt = randomHex(16);
  const hash = await hashPassword(newPassword, salt);

  await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
    .bind(hash, salt, user.id)
    .run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id).run();

  return json({ ok: true, relogin: true }, 200, { 'set-cookie': clearCookie() });
}
