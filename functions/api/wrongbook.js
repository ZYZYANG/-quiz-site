// GET /api/wrongbook  错题本：按错的次数从多到少排，带正确答案和解析
import { json, requireLogin } from './_lib.js';

export async function onRequestGet(context) {
  const { env, data } = context;
  const denied = requireLogin(context);
  if (denied) return denied;

  const { results } = await env.DB.prepare(
    `SELECT q.id, q.type, q.stem, q.options, q.answer, q.explanation, q.category,
            COUNT(*) AS wrong_times,
            MAX(a.answered_at) AS last_wrong_at
       FROM answers a
       JOIN questions q ON q.id = a.question_id
      WHERE a.user_id = ? AND a.is_correct = 0
      GROUP BY q.id
      ORDER BY wrong_times DESC, last_wrong_at DESC
      LIMIT 300`
  )
    .bind(data.user.id)
    .all();

  const items = (results || []).map((r) => {
    let options = [];
    try {
      options = JSON.parse(r.options || '[]');
    } catch {
      options = [];
    }
    return {
      id: r.id,
      type: r.type,
      stem: r.stem,
      options,
      answer: r.answer,
      explanation: r.explanation || '',
      category: r.category || '',
      wrong_times: r.wrong_times,
      last_wrong_at: r.last_wrong_at,
    };
  });

  return json({ items });
}
