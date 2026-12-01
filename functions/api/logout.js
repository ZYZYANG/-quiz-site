// POST /api/logout  退出登录
import { json, readCookie, clearCookie } from './_lib.js';

export async function onRequestPost({ request, env }) {
  const token = readCookie(request, 'sid');
  if (token) {
    await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  }
  return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
}
