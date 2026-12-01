// GET /api/categories  题库里现有的分类（下拉框用）
import { json } from './_lib.js';

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(
    'SELECT category, COUNT(*) AS n FROM questions WHERE active = 1 GROUP BY category ORDER BY n DESC'
  ).all();
  const items = (results || [])
    .map((r) => ({ name: r.category || '未分类', count: r.n }))
    .filter((r) => r.name);
  return json({ items });
}
