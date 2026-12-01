// GET /api/records  我的成绩记录（只返回已交卷的）
import { json, requireLogin } from './_lib.js';

export async function onRequestGet(context) {
  const { env, data } = context;
  const denied = requireLogin(context);
  if (denied) return denied;

  const { results } = await env.DB.prepare(
    `SELECT id, total, correct, score, started_at, submitted_at
       FROM runs
      WHERE user_id = ? AND submitted_at IS NOT NULL
      ORDER BY submitted_at DESC
      LIMIT 100`
  )
    .bind(data.user.id)
    .all();

  const records = (results || []).map((r) => ({
    run_id: r.id,
    total: r.total,
    correct: r.correct,
    score: r.score,
    spent_seconds: Math.max(0, Math.round((r.submitted_at - r.started_at) / 1000)),
    submitted_at: r.submitted_at,
  }));

  return json({ records });
}
