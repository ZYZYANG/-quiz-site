// ============================================================
// 所有 /api/* 请求都会先经过这里：识别当前登录用户 + 加安全响应头
// ============================================================
import { readCookie } from './_lib.js';

export async function onRequest(context) {
  const { request, env, next, data } = context;
  const token = readCookie(request, 'sid');

  data.user = null;
  if (token) {
    const row = await env.DB.prepare(
      `SELECT u.id, u.username, u.display_name, u.role, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`
    )
      .bind(token, Date.now())
      .first();
    if (row) data.user = row;
  }

  const response = await next();
  const headers = new Headers(response.headers);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'same-origin');
  headers.set('x-frame-options', 'DENY');
  return new Response(response.body, { status: response.status, headers });
}
