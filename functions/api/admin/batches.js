// GET /api/admin/batches  题库的「导入批次」列表
// 同一次「确认导入」的题目 created_at 完全相同，所以可以直接按 created_at 分组，
// 不用额外加字段，老库也不用再做一次升级。
import { json, requireLogin } from '../_lib.js';

async function requireAdmin(context) {
  const denied = requireLogin(context);
  if (denied) return denied;
  if (!context.data.user || context.data.user.role !== 'admin') {
    return json({ error: '只有管理员才能查看导入批次' }, 403);
  }
  return null;
}

export async function onRequestGet(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { env } = context;

  const { results } = await env.DB.prepare(
    `SELECT created_at AS batch,
            COUNT(*) AS total,
            SUM(CASE WHEN active = 1 THEN 1 ELSE 0 END) AS active_count
       FROM questions
      GROUP BY created_at
      ORDER BY created_at DESC
      LIMIT 50`
  ).all();

  const items = (results || []).map((row, index) => ({
    batch: row.batch,
    total: row.total || 0,
    active_count: row.active_count || 0,
    latest: index === 0,
  }));

  return json({ items });
}
