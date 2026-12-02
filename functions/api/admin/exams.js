// 管理接口：考试管理
//   GET    /api/admin/exams            考试列表（含应考/已完成人数）
//   GET    /api/admin/exams?id=3       某场考试的参考名单与完成情况
//   POST   /api/admin/exams            发布考试
//   DELETE /api/admin/exams?id=3       取消考试（软删除，历史成绩保留）
import { json, requireLogin, readJson } from '../_lib.js';

function parseIds(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.map(Number) : [];
  } catch {
    return [];
  }
}

async function requireAdmin(context) {
  const denied = requireLogin(context);
  if (denied) return denied;
  if (!context.data.user || context.data.user.role !== 'admin') {
    return json({ error: '只有管理员才能管理考试' }, 403);
  }
  return null;
}

export async function onRequestGet(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env } = context;
  const url = new URL(request.url);
  const idParam = url.searchParams.get('id');

  // 详情：某场考试谁考了、谁没考
  if (idParam) {
    const id = Number(idParam);
    if (!Number.isInteger(id) || id <= 0) return json({ error: '缺少考试编号' }, 400);

    const exam = await env.DB.prepare('SELECT * FROM exams WHERE id = ?').bind(id).first();
    if (!exam) return json({ error: '没有找到这场考试' }, 404);

    const assignees = parseIds(exam.assignee_ids);
    const userResult = await env.DB.prepare(
      "SELECT id, username, display_name FROM users WHERE active = 1 ORDER BY id ASC"
    ).all();
    const users = (userResult.results || []).filter(
      (u) => exam.audience !== 'pick' || assignees.includes(u.id)
    );

    const runResult = await env.DB.prepare(
      `SELECT user_id, score, correct, total, submitted_at
         FROM runs
        WHERE exam_id = ? AND submitted_at IS NOT NULL`
    )
      .bind(id)
      .all();
    const byUser = new Map((runResult.results || []).map((r) => [r.user_id, r]));

    const now = Date.now();
    const participants = users.map((u) => {
      const run = byUser.get(u.id);
      let status = 'pending';
      if (run) status = run.score >= exam.pass_score ? 'passed' : 'failed';
      else if (exam.deadline <= now) status = 'missing';
      return {
        id: u.id,
        username: u.username,
        display_name: u.display_name || '',
        status,
        score: run ? run.score : null,
        correct: run ? run.correct : null,
        total: run ? run.total : null,
        submitted_at: run ? run.submitted_at : null,
        on_time: run ? run.submitted_at <= exam.deadline : null,
      };
    });

    return json({
      exam: {
        id: exam.id,
        title: exam.title,
        description: exam.description || '',
        question_count: parseIds(exam.question_ids).length,
        pass_score: exam.pass_score,
        deadline: exam.deadline,
        audience: exam.audience,
        created_at: exam.created_at,
      },
      participants,
    });
  }

  const examResult = await env.DB.prepare('SELECT * FROM exams WHERE active = 1 ORDER BY id DESC').all();
  const runResult = await env.DB.prepare(
    `SELECT exam_id, COUNT(DISTINCT user_id) AS n
       FROM runs
      WHERE exam_id IS NOT NULL AND submitted_at IS NOT NULL
      GROUP BY exam_id`
  ).all();
  const doneMap = new Map((runResult.results || []).map((r) => [r.exam_id, r.n]));

  const userCountRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM users WHERE active = 1').first();
  const allUsers = userCountRow ? userCountRow.n || 0 : 0;

  const now = Date.now();
  const items = (examResult.results || []).map((exam) => ({
    id: exam.id,
    title: exam.title,
    description: exam.description || '',
    question_count: parseIds(exam.question_ids).length,
    pass_score: exam.pass_score,
    deadline: exam.deadline,
    audience: exam.audience,
    assignee_count: exam.audience === 'pick' ? parseIds(exam.assignee_ids).length : allUsers,
    done_count: doneMap.get(exam.id) || 0,
    expired: exam.deadline <= now,
    created_at: exam.created_at,
  }));

  return json({ items });
}

export async function onRequestPost(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env, data } = context;
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const title = String(body.title || '').trim();
  if (!title) return json({ error: '请填写考试名称' }, 400);
  if (title.length > 60) return json({ error: '考试名称不要超过 60 个字' }, 400);

  const deadline = Number(body.deadline);
  if (!Number.isFinite(deadline) || deadline <= Date.now()) {
    return json({ error: '截止时间必须晚于现在' }, 400);
  }

  let passScore = parseInt(body.pass_score, 10);
  if (!Number.isFinite(passScore)) passScore = 60;
  passScore = Math.min(Math.max(passScore, 0), 100);

  const audience = body.audience === 'pick' ? 'pick' : 'all';
  let assigneeIds = [];
  if (audience === 'pick') {
    assigneeIds = (Array.isArray(body.assignee_ids) ? body.assignee_ids : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    if (assigneeIds.length === 0) return json({ error: '选择「指定人员」时至少要勾选一个人' }, 400);
  }

  // 题目：三种来源，按优先级依次尝试
  //   1) question_ids   手动勾选
  //   2) pick.batch     某一批导入的题目（整批，按 id 顺序）
  //   3) pick.category + pick.count  按分类随机抽
  let questionIds = (Array.isArray(body.question_ids) ? body.question_ids : [])
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);

  const pick = body.pick && typeof body.pick === 'object' ? body.pick : null;

  if (questionIds.length === 0 && pick && pick.batch) {
    const batch = Number(pick.batch);
    if (!Number.isInteger(batch) || batch <= 0) return json({ error: '导入批次不正确' }, 400);

    const picked = await env.DB.prepare(
      'SELECT id FROM questions WHERE active = 1 AND created_at = ? ORDER BY id ASC'
    )
      .bind(batch)
      .all();

    questionIds = (picked.results || []).map((r) => r.id);
    if (questionIds.length === 0) {
      return json({ error: '这一批题目已经没有可用题目了（可能都被下架了），请换一种选题方式' }, 400);
    }
  }

  if (questionIds.length === 0 && pick && !pick.batch) {
    const pickCount = Math.min(Math.max(parseInt(pick.count, 10) || 10, 1), 200);
    const pickCategory = String(pick.category || '').trim();
    const where = ['active = 1'];
    const params = [];
    if (pickCategory) {
      where.push('category = ?');
      params.push(pickCategory);
    }
    const picked = await env.DB.prepare(
      `SELECT id FROM questions WHERE ${where.join(' AND ')} ORDER BY RANDOM() LIMIT ${pickCount}`
    )
      .bind(...params)
      .all();
    questionIds = (picked.results || []).map((r) => r.id);
    if (questionIds.length === 0) return json({ error: '按这个条件没有抽到题目，请换分类或先导入题库' }, 400);
  }

  if (questionIds.length === 0) return json({ error: '请至少选择一道题目' }, 400);
  if (questionIds.length > 500) return json({ error: '一场考试最多 500 道题' }, 400);

  // 去重但保留顺序
  const seen = new Set();
  questionIds = questionIds.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const info = await env.DB.prepare(
    `INSERT INTO exams (title, description, question_ids, pass_score, deadline, audience, assignee_ids, active, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  )
    .bind(
      title,
      String(body.description || '').trim(),
      JSON.stringify(questionIds),
      passScore,
      deadline,
      audience,
      JSON.stringify(assigneeIds),
      data.user.id,
      Date.now()
    )
    .run();

  return json({
    ok: true,
    id: Number(info.meta.last_row_id),
    question_count: questionIds.length,
    assignee_count: audience === 'pick' ? assigneeIds.length : 0,
  });
}

export async function onRequestDelete(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env } = context;
  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id) || id <= 0) return json({ error: '缺少考试编号' }, 400);

  const info = await env.DB.prepare('UPDATE exams SET active = 0 WHERE id = ?').bind(id).run();
  if (!info.meta || info.meta.changes === 0) return json({ error: '没有找到这场考试' }, 404);

  return json({ ok: true, id });
}
