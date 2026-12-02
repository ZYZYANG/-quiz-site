// GET /api/quiz?count=10&category=xxx  抽题并开始一次练习
// GET /api/quiz?from=wrong&count=10     错题重练：只抽自己答错过的题
import { json, requireLogin, publicQuestion } from './_lib.js';

export async function onRequestGet(context) {
  const { request, env, data } = context;
  const denied = requireLogin(context);
  if (denied) return denied;

  const url = new URL(request.url);
  const rawCount = parseInt(url.searchParams.get('count') || '10', 10);
  const count = Math.min(Math.max(Number.isFinite(rawCount) ? rawCount : 10, 1), 50);
  const category = (url.searchParams.get('category') || '').trim();
  const fromWrong = url.searchParams.get('from') === 'wrong';

  let results;

  if (fromWrong) {
    // 错题重练：从「自己答错过的题」里随机抽，题库里已下架的题不再出现
    const wrong = await env.DB.prepare(
      `SELECT q.id, q.type, q.stem, q.options, q.category, q.difficulty
         FROM questions q
        WHERE q.active = 1
          AND q.id IN (
            SELECT a.question_id FROM answers a
             WHERE a.user_id = ? AND a.is_correct = 0
          )
        ORDER BY RANDOM()
        LIMIT ${count}`
    )
      .bind(data.user.id)
      .all();
    results = wrong.results;

    if (!results || results.length === 0) {
      return json({ error: '错题本里还没有题目，先去答一次题吧' }, 400);
    }
  } else {
    const where = ['active = 1'];
    const params = [];
    if (category) {
      where.push('category = ?');
      params.push(category);
    }

    const found = await env.DB.prepare(
      `SELECT id, type, stem, options, category, difficulty
         FROM questions
        WHERE ${where.join(' AND ')}
        ORDER BY RANDOM()
        LIMIT ${count}`
    )
      .bind(...params)
      .all();
    results = found.results;

    if (!results || results.length === 0) {
      return json({ error: '题库里还没有可用的题目，请先让管理员导入题库' }, 400);
    }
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
