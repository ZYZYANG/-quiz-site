// 考试（员工端）
//   GET  /api/exams                 我的考试列表（待考 / 已完成 / 已逾期）
//   POST /api/exams  { exam_id }    进入考试，返回固定题目
import { json, requireLogin, readJson, publicQuestion } from './_lib.js';

function parseIds(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.map(Number) : [];
  } catch {
    return [];
  }
}

function examAppliesTo(exam, userId) {
  if (exam.audience !== 'pick') return true;
  return parseIds(exam.assignee_ids).includes(userId);
}

function questionCount(raw) {
  return parseIds(raw).length;
}

export async function onRequestGet(context) {
  const denied = requireLogin(context);
  if (denied) return denied;

  const { env, data } = context;
  const userId = data.user.id;

  const examResult = await env.DB.prepare(
    `SELECT id, title, description, question_ids, pass_score, deadline, audience, assignee_ids, created_at
       FROM exams
      WHERE active = 1`
  ).all();

  const runResult = await env.DB.prepare(
    `SELECT id, exam_id, score, correct, total, submitted_at
       FROM runs
      WHERE user_id = ? AND exam_id IS NOT NULL`
  )
    .bind(userId)
    .all();

  const runByExam = new Map();
  (runResult.results || []).forEach((r) => {
    // 同一场考试可能有历史脏数据，优先取已交卷的那条
    const prev = runByExam.get(r.exam_id);
    if (!prev || (!prev.submitted_at && r.submitted_at)) runByExam.set(r.exam_id, r);
  });

  const now = Date.now();
  const items = [];

  (examResult.results || []).forEach((exam) => {
    if (!examAppliesTo(exam, userId)) return;

    const run = runByExam.get(exam.id);
    let status = 'todo';
    if (run && run.submitted_at) status = 'done';
    else if (exam.deadline <= now) status = 'expired';
    else if (run) status = 'started';

    items.push({
      id: exam.id,
      title: exam.title,
      description: exam.description || '',
      question_count: questionCount(exam.question_ids),
      pass_score: exam.pass_score,
      deadline: exam.deadline,
      status,
      score: run && run.submitted_at ? run.score : null,
      correct: run && run.submitted_at ? run.correct : null,
      total: run && run.submitted_at ? run.total : null,
      submitted_at: run && run.submitted_at ? run.submitted_at : null,
      on_time: run && run.submitted_at ? run.submitted_at <= exam.deadline : null,
    });
  });

  // 待考和进行中排前面（按截止时间由近到远），然后已完成，最后已逾期
  const order = { started: 0, todo: 0, done: 1, expired: 2 };
  items.sort((a, b) => {
    const diff = order[a.status] - order[b.status];
    if (diff !== 0) return diff;
    if (a.status === 'done' || a.status === 'expired') return (b.submitted_at || b.deadline) - (a.submitted_at || a.deadline);
    return a.deadline - b.deadline;
  });

  return json({ items, pending: items.filter((i) => i.status === 'todo' || i.status === 'started').length });
}

export async function onRequestPost(context) {
  const denied = requireLogin(context);
  if (denied) return denied;

  const { request, env, data } = context;
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const examId = Number(body.exam_id);
  if (!Number.isInteger(examId) || examId <= 0) return json({ error: '缺少考试编号' }, 400);

  const userId = data.user.id;
  const exam = await env.DB.prepare('SELECT * FROM exams WHERE id = ? AND active = 1')
    .bind(examId)
    .first();
  if (!exam) return json({ error: '这场考试不存在或已被删除' }, 404);
  if (!examAppliesTo(exam, userId)) return json({ error: '这场考试没有指派给你' }, 403);

  let ids = parseIds(exam.question_ids);
  if (ids.length === 0) return json({ error: '这场考试还没有题目，请联系管理员' }, 400);

  const existing = await env.DB.prepare(
    'SELECT id, submitted_at FROM runs WHERE user_id = ? AND exam_id = ? ORDER BY id DESC LIMIT 1'
  )
    .bind(userId, examId)
    .first();

  if (existing && existing.submitted_at) {
    return json({ error: '这场考试你已提交过，不能重复作答' }, 409);
  }
  if (exam.deadline <= Date.now()) {
    return json({ error: '这场考试已过截止时间，不能再作答' }, 403);
  }

  const placeholders = ids.map(() => '?').join(',');
  const { results } = await env.DB.prepare(
    `SELECT id, type, stem, options, category, difficulty
       FROM questions
      WHERE id IN (${placeholders})`
  )
    .bind(...ids)
    .all();

  const byId = new Map((results || []).map((q) => [q.id, q]));
  // 按发布时保存的顺序出题；被下架的题仍然保留在卷子里
  const ordered = ids.map((id) => byId.get(id)).filter(Boolean);
  if (ordered.length === 0) return json({ error: '这场考试的题目已被清空，请联系管理员' }, 400);

  let runId;
  if (existing) {
    // 上次进去没交卷，直接接着做，不占用新的一次机会
    runId = existing.id;
    await env.DB.prepare('UPDATE runs SET question_ids = ?, total = ? WHERE id = ?')
      .bind(JSON.stringify(ids), ids.length, runId)
      .run();
  } else {
    const info = await env.DB.prepare(
      `INSERT INTO runs (user_id, mode, exam_id, question_ids, total, correct, score, started_at)
       VALUES (?, 'exam', ?, ?, ?, 0, 0, ?)`
    )
      .bind(userId, examId, JSON.stringify(ids), ids.length, Date.now())
      .run();
    runId = Number(info.meta.last_row_id);
  }

  return json({
    run_id: runId,
    exam: {
      id: exam.id,
      title: exam.title,
      description: exam.description || '',
      pass_score: exam.pass_score,
      deadline: exam.deadline,
    },
    resumed: !!existing,
    questions: ordered.map(publicQuestion),
  });
}
