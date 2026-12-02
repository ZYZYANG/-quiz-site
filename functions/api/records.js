// GET /api/records  我的成绩记录（只返回已交卷的）
import { json, requireLogin } from './_lib.js';

export async function onRequestGet(context) {
  const { env, data } = context;
  const denied = requireLogin(context);
  if (denied) return denied;

  const { results } = await env.DB.prepare(
    `SELECT r.id, r.total, r.correct, r.score, r.started_at, r.submitted_at,
            r.mode, r.exam_id, e.title AS exam_title, e.deadline AS exam_deadline,
            e.pass_score AS exam_pass_score
       FROM runs r
       LEFT JOIN exams e ON e.id = r.exam_id
      WHERE r.user_id = ? AND r.submitted_at IS NOT NULL
      ORDER BY r.submitted_at DESC
      LIMIT 200`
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
    mode: r.mode || 'practice',
    exam_id: r.exam_id || null,
    exam_title: r.exam_title || '',
    passed: r.exam_pass_score == null ? null : r.score >= r.exam_pass_score,
    on_time: r.exam_deadline == null ? null : r.submitted_at <= r.exam_deadline,
  }));

  return json({ records });
}
