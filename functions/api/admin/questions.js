// 管理接口：题目查询 / 批量导入 / 下架
//   GET    /api/admin/questions?q=关键字&limit=50&offset=0
//   POST   /api/admin/questions        请求体 { items: [ {type, stem, options, answer, ...} ] }
//   DELETE /api/admin/questions?id=12  下架（软删除，历史成绩里仍能看到这道题）
import { json, requireLogin, readJson, normalizeAnswer } from '../_lib.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const MAX_BATCH = 50;

async function requireAdmin(context) {
  const denied = requireLogin(context);
  if (denied) return denied;
  if (!context.data.user || context.data.user.role !== 'admin') {
    return json({ error: '只有管理员才能管理题库' }, 403);
  }
  return null;
}

function normalizeType(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (['multiple', 'multi', '多选', '多选题', '2'].includes(v)) return 'multiple';
  if (['judge', 'truefalse', 'tf', '判断', '判断题', '3'].includes(v)) return 'judge';
  return 'single';
}

function normalizeOptions(rawOptions, type) {
  if (type === 'judge') {
    return [
      { key: 'T', text: '正确' },
      { key: 'F', text: '错误' },
    ];
  }
  const list = Array.isArray(rawOptions) ? rawOptions : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const text = typeof item === 'string' ? item : String(item && item.text != null ? item.text : '');
    const trimmed = text.trim();
    if (!trimmed) continue;
    out.push({ key: LETTERS[out.length] || String(out.length + 1), text: trimmed });
  }
  return out;
}

function normalizeJudgeAnswer(raw) {
  const v = String(raw || '').trim().toUpperCase();
  if (['T', 'TRUE', '1', '对', '正确', '是', '√', '✓', 'Y'].includes(v)) return 'T';
  if (['F', 'FALSE', '0', '错', '错误', '否', '×', 'X', 'N'].includes(v)) return 'F';
  return '';
}

// 把一条原始数据整理成数据库能存的结构；不合法就返回错误原因
function buildItem(raw) {
  if (!raw || typeof raw !== 'object') return { error: '题目格式不正确' };

  const stem = String(raw.stem || '').trim();
  if (!stem) return { error: '题干不能为空' };

  const type = normalizeType(raw.type);
  const options = normalizeOptions(raw.options, type);

  if (type !== 'judge' && options.length < 2) {
    return { error: `题目「${stem.slice(0, 20)}」至少要有 2 个选项` };
  }

  let answer = '';
  if (type === 'judge') {
    answer = normalizeJudgeAnswer(raw.answer);
    if (!answer) return { error: `判断题「${stem.slice(0, 20)}」的答案必须是 对/错` };
  } else {
    answer = normalizeAnswer(raw.answer);
    if (!answer) return { error: `题目「${stem.slice(0, 20)}」缺少正确答案` };
    const keys = options.map((o) => o.key).join('');
    for (const ch of answer) {
      if (!keys.includes(ch)) {
        return { error: `题目「${stem.slice(0, 20)}」的答案 ${ch} 不在选项里` };
      }
    }
    if (type === 'single' && answer.length !== 1) {
      return { error: `题目「${stem.slice(0, 20)}」是单选题，只能有一个答案` };
    }
  }

  let difficulty = parseInt(raw.difficulty, 10);
  if (!Number.isFinite(difficulty) || difficulty < 1) difficulty = 1;
  if (difficulty > 5) difficulty = 5;

  return {
    value: {
      type,
      stem,
      options,
      answer,
      explanation: String(raw.explanation || '').trim(),
      category: String(raw.category || '').trim() || '未分类',
      difficulty,
    },
  };
}

export async function onRequestGet(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env } = context;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim();
  const rawLimit = parseInt(url.searchParams.get('limit') || '50', 10);
  const rawOffset = parseInt(url.searchParams.get('offset') || '0', 10);
  const limit = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 50, 1), 200);
  const offset = Math.max(Number.isFinite(rawOffset) ? rawOffset : 0, 0);

  const where = [];
  const params = [];
  if (q) {
    where.push('(stem LIKE ? OR category LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM questions ${whereSql}`)
    .bind(...params)
    .first();

  const { results } = await env.DB.prepare(
    `SELECT id, type, stem, options, answer, explanation, category, difficulty, active, created_at
       FROM questions ${whereSql}
      ORDER BY id DESC
      LIMIT ? OFFSET ?`
  )
    .bind(...params, limit, offset)
    .all();

  const items = (results || []).map((r) => {
    let options = [];
    try {
      options = JSON.parse(r.options || '[]');
    } catch {
      options = [];
    }
    return { ...r, options };
  });

  return json({ total: countRow ? countRow.n : 0, items });
}

export async function onRequestPost(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env } = context;
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const rawItems = Array.isArray(body.items) ? body.items : [body];
  if (rawItems.length === 0) return json({ error: '没有要导入的题目' }, 400);
  if (rawItems.length > 500) return json({ error: '一次最多导入 500 道题，请分批导入' }, 400);

  const now = Date.now();
  const valid = [];
  const errors = [];

  rawItems.forEach((raw, index) => {
    const built = buildItem(raw);
    if (built.error) {
      errors.push({ row: index + 1, error: built.error });
    } else {
      valid.push(built.value);
    }
  });

  // 分批发给 D1，每批最多 50 条语句
  for (let i = 0; i < valid.length; i += MAX_BATCH) {
    const chunk = valid.slice(i, i + MAX_BATCH);
    const statements = chunk.map((item) =>
      env.DB.prepare(
        `INSERT INTO questions (type, stem, options, answer, explanation, category, difficulty, active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).bind(
        item.type,
        item.stem,
        JSON.stringify(item.options),
        item.answer,
        item.explanation,
        item.category,
        item.difficulty,
        now
      )
    );
    await env.DB.batch(statements);
  }

  return json({ ok: true, inserted: valid.length, failed: errors.length, errors });
}

export async function onRequestDelete(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env } = context;
  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id'));

  if (!Number.isInteger(id) || id <= 0) return json({ error: '缺少题目编号' }, 400);

  const info = await env.DB.prepare('UPDATE questions SET active = 0 WHERE id = ?').bind(id).run();
  if (!info.meta || info.meta.changes === 0) return json({ error: '没有找到这道题' }, 404);

  return json({ ok: true, id });
}
