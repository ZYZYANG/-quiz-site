// GET /api/me  返回当前登录用户（前端用它判断要不要跳登录页）
import { json } from './_lib.js';

export async function onRequestGet({ data }) {
  if (!data.user) return json({ user: null }, 200);
  return json({ user: data.user }, 200);
}
