// POST /api/submit  交卷判分
// 请求：{ run_id: 12, answers: [{ question_id: 3, choice: "A" }, ...] }
// 答案只在这里比对，前端拿不到正确答案
import { json, requireLogin, readJson, normalizeAnswer } from './_lib.js';

export async function onRequestPost(context) {
  const { request, env, data } = context;
  const denied = requireLogin(context);
  if (denied) return denied;

  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const runId = Number(body.run_id);
  if (!Number.isInteger(runId) || runId <= 0) return json({ error: '缺少答题记录编号' }, 400);

  const run = await env.DB.prepare('SELECT * FROM runs WHERE id = ? AND user_id = ?')
    .bind(runId, data.user.id)
    .first();
  if (!run) return json({ error: '找不到这次答题记录' }, 404);
  if (run.submitted_at) return json({ error: '这次答题已经交过卷了，不能重复提交' }, 409);

  let ids = [];
  try {
    ids = JSON.parse(run.question_ids);
  } catch {
    ids = [];
  }
  ids = ids.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return json({ error: '答题记录已损坏，请重新开始' }, 400);

  const placeholders = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT id, stem, type, options, answer, explanation
       FROM questions
      WHERE id IN (${placeholders})`
  )
    .bind(...ids)
    .all();

  const questionById = new Map((results || []).map((q) => [q.id, q]));

  const submitted = new Map();
  for (const item of Array.isArray(body.answers) ? body.answers : []) {
    if (!item) continue;
    submitted.set(Number(item.question_id), item.choice);
  }

  const now = Date.now();
  const statements = [];
  const review = [];
  let correctCount = 0;

  for (const id of ids) {
    const q = questionById.get(id);
    if (!q) continue;

    const mine = normalizeAnswer(submitted.get(id));
    const right = normalizeAnswer(q.answer);
    const isCorrect = mine !== '' && mine === right;
    if (isCorrect) correctCount += 1;

    statements.push(
      env.DB.prepare(
        `INSERT INTO answers (run_id, user_id, question_id, user_answer, is_correct, answered_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(runId, data.user.id, id, mine, isCorrect ? 1 : 0, now)
    );

    let options = [];
    try {
      options = JSON.parse(q.options || '[]');
    } catch {
      options = [];
    }

    review.push({
      question_id: id,
      stem: q.stem,
      type: q.type,
      options,
      correct: isCorrect,
      your_answer: mine,
      right_answer: right,
      explanation: q.explanation || '',
    });
  }

  const total = ids.length;
  const score = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  statements.push(
    env.DB.prepare('UPDATE runs SET correct = ?, score = ?, submitted_at = ? WHERE id = ?').bind(
      correctCount,
      score,
      now,
      runId
    )
  );

  await env.DB.batch(statements);

  // 如果是正式的待办考试，附带及格线与考试信息，前端好显示「通过 / 未通过」
  let exam = null;
  if (run.exam_id) {
    const row = await env.DB.prepare('SELECT id, title, pass_score, deadline FROM exams WHERE id = ?')
      .bind(run.exam_id)
      .first();
    if (row) {
      exam = {
        id: row.id,
        title: row.title,
        pass_score: row.pass_score,
        passed: score >= row.pass_score,
        on_time: now <= row.deadline,
      };
    }
  }

  return json({ ok: true, run_id: runId, total, correct: correctCount, score, review, exam });
}
