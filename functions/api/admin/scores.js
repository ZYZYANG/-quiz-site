// 管理接口：用户成绩（只读）
//   GET /api/admin/scores?view=summary                      每人汇总：次数/平均/最高/最低/最近一次
//   GET /api/admin/scores?view=exam&exam_id=3               某场考试的成绩单（谁考了、多少分、是否及格）
//   GET /api/admin/scores?view=records&exam_id=&user_id=&keyword=&sort=   全部交卷明细
//   GET /api/admin/scores?view=run&run_id=12                单次交卷的逐题明细
// 说明：
//   - 全部是查询，不写任何表，也不改数据库结构
//   - 只有管理员能调用，普通员工一律 403
//   - exam_id=0 表示"自由练习"（runs.exam_id IS NULL）
//   - 一次最多返回 1000 行，防止超出 D1 免费额度
import { json, requireLogin } from '../_lib.js';

const MAX_ROWS = 1000;

function parseIds(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.map(Number) : [];
  } catch {
    return [];
  }
}

function parseOptions(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function requireAdmin(context) {
  const denied = requireLogin(context);
  if (denied) return denied;
  if (!context.data.user || context.data.user.role !== 'admin') {
    return json({ error: '只有管理员才能查看用户成绩' }, 403);
  }
  return null;
}

// 取整到 1 位小数，null 保持 null（没交过卷的人不要显示 0 分）
function round1(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 10) / 10;
}

function toInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

// 把用户输入里的 % _ \ 转义，否则搜 "A%" 会变成通配符
function likePattern(keyword) {
  const text = String(keyword).replace(/[\\%_]/g, (ch) => '\\' + ch);
  return '%' + text + '%';
}

// 筛选下拉框要用的两个列表：考试（含已取消的）和员工（含已停用的）
async function loadFilters(env) {
  const examResult = await env.DB.prepare(
    'SELECT id, title, pass_score, deadline, active FROM exams ORDER BY id DESC LIMIT 200'
  ).all();
  const userResult = await env.DB.prepare(
    'SELECT id, username, display_name, active FROM users ORDER BY id ASC'
  ).all();

  return {
    exams: (examResult.results || []).map((e) => ({
      id: e.id,
      title: e.title || '',
      pass_score: e.pass_score,
      deadline: e.deadline,
      active: e.active,
    })),
    users: (userResult.results || []).map((u) => ({
      id: u.id,
      username: u.username,
      display_name: u.display_name || '',
      active: u.active,
    })),
  };
}

// ---------- view=summary：每人一行 ----------
async function summaryView(env, sort) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.username, u.display_name, u.active, u.created_at,
            COALESCE(s.attempts, 0)   AS attempts,
            s.avg_score, s.best_score, s.worst_score, s.last_at
       FROM users u
       LEFT JOIN (
              SELECT user_id,
                     COUNT(*)       AS attempts,
                     AVG(score)     AS avg_score,
                     MAX(score)     AS best_score,
                     MIN(score)     AS worst_score,
                     MAX(submitted_at) AS last_at
                FROM runs
               WHERE submitted_at IS NOT NULL
               GROUP BY user_id
            ) s ON s.user_id = u.id
      ORDER BY u.id ASC`
  ).all();

  // 最近一次交卷得了多少分：取这个人"交卷时间最新"的那条记录，
  // 和上面的 last_at 用同一个口径，避免出现「最近交卷时间是 5 号，分数却是 3 号的」
  const lastResult = await env.DB.prepare(
    `SELECT r.user_id, r.score
       FROM runs r
      WHERE r.submitted_at IS NOT NULL
        AND r.id = (
              SELECT r2.id FROM runs r2
               WHERE r2.user_id = r.user_id AND r2.submitted_at IS NOT NULL
               ORDER BY r2.submitted_at DESC, r2.id DESC
               LIMIT 1
            )`
  ).all();
  const lastScoreMap = new Map((lastResult.results || []).map((r) => [r.user_id, r.score]));

  const items = (results || []).map((u) => ({
    user_id: u.id,
    username: u.username,
    display_name: u.display_name || '',
    active: u.active,
    attempts: u.attempts || 0,
    avg_score: round1(u.avg_score),
    best_score: u.best_score === null || u.best_score === undefined ? null : u.best_score,
    worst_score: u.worst_score === null || u.worst_score === undefined ? null : u.worst_score,
    last_score: lastScoreMap.has(u.id) ? lastScoreMap.get(u.id) : null,
    last_at: u.last_at || null,
  }));

  // 排序：没有交过卷的人永远排在最后，避免 0 分混进榜单
  const byScore = (a, b, dir) => {
    const av = a.avg_score;
    const bv = b.avg_score;
    if (av === null && bv === null) return a.user_id - b.user_id;
    if (av === null) return 1;
    if (bv === null) return -1;
    return dir === 'asc' ? av - bv : bv - av;
  };

  if (sort === 'avg_asc') items.sort((a, b) => byScore(a, b, 'asc'));
  else if (sort === 'avg_desc') items.sort((a, b) => byScore(a, b, 'desc'));
  else if (sort === 'attempts_desc') items.sort((a, b) => b.attempts - a.attempts || a.user_id - b.user_id);
  else if (sort === 'recent') items.sort((a, b) => (b.last_at || 0) - (a.last_at || 0));

  const withScore = items.filter((i) => i.attempts > 0);
  const allAvg = withScore.length
    ? Math.round((withScore.reduce((sum, i) => sum + (i.avg_score || 0), 0) / withScore.length) * 10) / 10
    : null;

  return {
    items,
    stats: {
      user_count: items.length,
      active_count: items.filter((i) => i.active).length,
      joined_count: withScore.length,
      never_count: items.length - withScore.length,
      avg_score: allAvg,
    },
  };
}

// ---------- view=exam：某场考试的成绩单 ----------
async function examView(env, examId) {
  const exam = await env.DB.prepare('SELECT * FROM exams WHERE id = ?').bind(examId).first();
  if (!exam) return { error: '没有找到这场考试' };

  const assignees = parseIds(exam.assignee_ids);

  // 应考名单：还在职（active=1）且这场考试发给了他的人，和「考试管理」里的口径一致
  const userResult = await env.DB.prepare(
    'SELECT id, username, display_name, active FROM users ORDER BY id ASC'
  ).all();
  const allUsers = userResult.results || [];
  const roster = allUsers.filter((u) => u.active === 1 && (exam.audience !== 'pick' || assignees.includes(u.id)));

  const runResult = await env.DB.prepare(
    `SELECT user_id, score, correct, total, started_at, submitted_at
       FROM runs
      WHERE exam_id = ? AND submitted_at IS NOT NULL
      ORDER BY submitted_at ASC`
  )
    .bind(examId)
    .all();

  const byUser = new Map();
  for (const run of runResult.results || []) byUser.set(run.user_id, run);

  const rosterIds = new Set(roster.map((u) => u.id));

  // 已经交过卷但已停用的人：历史成绩不能丢，单独附在后面并标灰
  const extras = allUsers
    .filter((u) => !rosterIds.has(u.id) && byUser.has(u.id))
    .map((u) => Object.assign({}, u, { inactive: true }));

  const participants = roster
    .map((u) => Object.assign({}, u, { inactive: false }))
    .concat(extras)
    .map((u) => {
      const run = byUser.get(u.id);
      let status = 'pending';
      if (run) status = run.score >= exam.pass_score ? 'passed' : 'failed';
      else if (exam.deadline <= Date.now()) status = 'missing';
      return {
        user_id: u.id,
        username: u.username,
        display_name: u.display_name || '',
        inactive: !!u.inactive,
        status,
        score: run ? run.score : null,
        correct: run ? run.correct : null,
        total: run ? run.total : null,
        spent_seconds: run ? Math.max(0, Math.round((run.submitted_at - (run.started_at || 0)) / 1000)) : null,
        submitted_at: run ? run.submitted_at : null,
        on_time: run ? run.submitted_at <= exam.deadline : null,
      };
    });

  const should = roster.length;
  const done = participants.filter((p) => p.submitted_at).length;
  const passed = participants.filter((p) => p.status === 'passed').length;

  return {
    exam: {
      id: exam.id,
      title: exam.title || '',
      description: exam.description || '',
      question_count: parseIds(exam.question_ids).length,
      pass_score: exam.pass_score,
      deadline: exam.deadline,
      audience: exam.audience,
      cancelled: exam.active ? false : true,
      created_at: exam.created_at,
    },
    participants,
    stats: {
      should_count: should,
      done_count: done,
      pending_count: should - roster.filter((u) => byUser.has(u.id)).length,
      passed_count: passed,
      failed_count: done - passed,
      done_rate: should > 0 ? Math.round((done / should) * 100) : 0,
      pass_rate: done > 0 ? Math.round((passed / done) * 100) : 0,
    },
  };
}

// ---------- view=records：全部交卷明细 ----------
async function recordsView(env, query) {
  const examRaw = query.get('exam_id');
  const userRaw = query.get('user_id');
  const keyword = (query.get('keyword') || '').trim();
  const sort = query.get('sort') || 'recent';

  const where = ['r.submitted_at IS NOT NULL'];
  const params = [];

  if (examRaw !== null && examRaw !== '') {
    const examId = toInt(examRaw, -1);
    if (examId === 0) where.push('r.exam_id IS NULL');
    else if (examId > 0) {
      where.push('r.exam_id = ?');
      params.push(examId);
    }
  }

  if (userRaw !== null && userRaw !== '') {
    const userId = toInt(userRaw, -1);
    if (userId > 0) {
      where.push('r.user_id = ?');
      params.push(userId);
    }
  }

  if (keyword) {
    const pattern = likePattern(keyword);
    where.push("(u.username LIKE ? ESCAPE '\\' OR u.display_name LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern);
  }

  let orderBy = 'r.submitted_at DESC, r.id DESC';
  if (sort === 'score_desc') orderBy = 'r.score DESC, r.submitted_at DESC';
  else if (sort === 'score_asc') orderBy = 'r.score ASC, r.submitted_at DESC';
  else if (sort === 'oldest') orderBy = 'r.submitted_at ASC, r.id ASC';

  const { results } = await env.DB.prepare(
    `SELECT r.id, r.user_id, r.mode, r.exam_id, r.total, r.correct, r.score,
            r.started_at, r.submitted_at,
            u.username, u.display_name, u.active AS user_active,
            e.title AS exam_title, e.pass_score, e.deadline
       FROM runs r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN exams e ON e.id = r.exam_id
      WHERE ${where.join(' AND ')}
      ORDER BY ${orderBy}
      LIMIT ${MAX_ROWS}`
  )
    .bind(...params)
    .all();

  const items = (results || []).map((r) => {
    const isExam = r.exam_id !== null && r.exam_id !== undefined;
    return {
      run_id: r.id,
      user_id: r.user_id,
      username: r.username || '（账号已删除）',
      display_name: r.display_name || '',
      user_active: r.user_active === 1,
      mode: r.mode || 'practice',
      exam_id: r.exam_id || null,
      exam_title: r.exam_title || '',
      total: r.total || 0,
      correct: r.correct || 0,
      score: r.score || 0,
      spent_seconds: Math.max(0, Math.round(((r.submitted_at || 0) - (r.started_at || 0)) / 1000)),
      submitted_at: r.submitted_at,
      passed: isExam && r.pass_score !== null && r.pass_score !== undefined ? r.score >= r.pass_score : null,
      on_time: isExam && r.deadline !== null && r.deadline !== undefined ? r.submitted_at <= r.deadline : null,
    };
  });

  const examRecords = items.filter((i) => i.passed !== null);
  return {
    items,
    truncated: items.length >= MAX_ROWS,
    stats: {
      count: items.length,
      exam_count: examRecords.length,
      practice_count: items.length - examRecords.length,
      passed_count: examRecords.filter((i) => i.passed).length,
    },
  };
}

// ---------- view=run：单次交卷的逐题明细 ----------
async function runView(env, runId) {
  const run = await env.DB.prepare(
    `SELECT r.id, r.user_id, r.mode, r.exam_id, r.total, r.correct, r.score,
            r.started_at, r.submitted_at,
            u.username, u.display_name,
            e.title AS exam_title, e.pass_score, e.deadline
       FROM runs r
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN exams e ON e.id = r.exam_id
      WHERE r.id = ?`
  )
    .bind(runId)
    .first();
  if (!run) return { error: '没有找到这条答题记录' };

  const answerResult = await env.DB.prepare(
    `SELECT a.question_id, a.user_answer, a.is_correct, a.answered_at,
            q.stem, q.type, q.options, q.answer, q.category, q.explanation
       FROM answers a
       LEFT JOIN questions q ON q.id = a.question_id
      WHERE a.run_id = ?
      ORDER BY a.id ASC`
  )
    .bind(runId)
    .all();

  const items = (answerResult.results || []).map((a) => ({
    question_id: a.question_id,
    stem: a.stem || '（这道题已经从题库里彻底删除）',
    type: a.type || 'single',
    category: a.category || '',
    options: parseOptions(a.options),
    user_answer: a.user_answer || '',
    right_answer: a.answer || '',
    is_correct: a.is_correct === 1,
    explanation: a.explanation || '',
  }));

  const isExam = run.exam_id !== null && run.exam_id !== undefined;

  return {
    run: {
      run_id: run.id,
      user_id: run.user_id,
      username: run.username || '（账号已删除）',
      display_name: run.display_name || '',
      mode: run.mode || 'practice',
      exam_id: run.exam_id || null,
      exam_title: run.exam_title || '',
      total: run.total || 0,
      correct: run.correct || 0,
      score: run.score || 0,
      spent_seconds: Math.max(0, Math.round(((run.submitted_at || 0) - (run.started_at || 0)) / 1000)),
      submitted_at: run.submitted_at,
      passed: isExam && run.pass_score !== null && run.pass_score !== undefined ? run.score >= run.pass_score : null,
      on_time: isExam && run.deadline !== null && run.deadline !== undefined ? run.submitted_at <= run.deadline : null,
    },
    items,
  };
}

export async function onRequestGet(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env } = context;
  const url = new URL(request.url);
  const query = url.searchParams;
  const view = query.get('view') || 'summary';

  // 下拉框要用的考试/员工列表，每个视角都附带，省一次请求
  const filters = await loadFilters(env);

  if (view === 'summary') {
    const data = await summaryView(env, query.get('sort') || 'id');
    return json(Object.assign({ ok: true, view, filters }, data));
  }

  if (view === 'exam') {
    const examId = toInt(query.get('exam_id'), 0);
    if (examId <= 0) return json({ error: '请先选择一场考试' }, 400);
    const data = await examView(env, examId);
    if (data.error) return json({ error: data.error }, 404);
    return json(Object.assign({ ok: true, view, filters }, data));
  }

  if (view === 'records') {
    const data = await recordsView(env, query);
    return json(Object.assign({ ok: true, view, filters }, data));
  }

  if (view === 'run') {
    const runId = toInt(query.get('run_id'), 0);
    if (runId <= 0) return json({ error: '缺少答题记录编号' }, 400);
    const data = await runView(env, runId);
    if (data.error) return json({ error: data.error }, 404);
    return json(Object.assign({ ok: true, view }, data));
  }

  return json({ error: '未知的查看方式' }, 400);
}
