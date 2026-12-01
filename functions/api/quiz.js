// GET /api/quiz?count=10&category=xxx  抽题并开始一次答题
import { json, requireLogin, publicQuestion } from './_lib.js';

export async function onRequestGet(context) {
  const { request, env, data } = context;
  const denied = requireLogin(context);
  if (denied) return denied;

  const url = new URL(request.url);
  const rawCount = parseInt(url.searchParams.get('count') || '10', 10);
  const count = Math.min(Math.max(Number.isFinite(rawCount) ? rawCount : 10, 1), 50);
  const category = (url.searchParams.get('category') || '').trim();

  const where = ['active = 1'];
  const params = [];
  if (category) {
    where.push('category = ?');
    params.push(category);
  }

  const { results } = await env.DB.prepare(
    `SELECT id, type, stem, options, category, difficulty
       FROM questions
      WHERE ${where.join(' AND ')}
      ORDER BY RANDOM()
      LIMIT ${count}`
  )
    .bind(...params)
    .all();

  if (!results || results.length === 0) {
    return json({ error: '题库里还没有可用的题目，请先让管理员导入题库' }, 400);
  }

  const ids = results.map((r) => r.id);
  const now = Date.now();
  const run = await env.DB.prepare(
    `INSERT INTO runs (user_id, mode, question_ids, total, correct, score, started_at)
     VALUES (?, 'practice', ?, ?, 0, 0, ?)`
  )
    .bind(data.user.id, JSON.stringify(ids), ids.length, now)
    .run();

  return json({
    run_id: Number(run.meta.last_row_id),
    questions: results.map(publicQuestion),
  });
}

// GET /api/categories  返回题库里有哪些分类（前端下拉框用）
