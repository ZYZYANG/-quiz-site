// GET /api/admin/users  员工列表（只有管理员能看，永远不返回密码）
import { json, requireLogin } from '../_lib.js';

export async function onRequestGet(context) {
  const denied = requireLogin(context);
  if (denied) return denied;
  if (!context.data.user || context.data.user.role !== 'admin') {
    return json({ error: '只有管理员才能查看员工列表' }, 403);
  }

  const { results } = await env.DB.prepare(
    `SELECT u.id, u.username, u.display_name, u.role, u.active, u.created_at,
            (SELECT COUNT(*) FROM runs r WHERE r.user_id = u.id AND r.submitted_at IS NOT NULL) AS exam_count,
            (SELECT MAX(r.submitted_at) FROM runs r WHERE r.user_id = u.id AND r.submitted_at IS NOT NULL) AS last_exam_at
       FROM users u
      ORDER BY u.id ASC`
  ).all();

  return json({ items: results || [] });
}
