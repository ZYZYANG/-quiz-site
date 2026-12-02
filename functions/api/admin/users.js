// 管理接口：用户管理
//   GET    /api/admin/users               员工列表（含考试完成情况）
//   PATCH  /api/admin/users   { id, active }   停用 / 启用账号
//   POST   /api/admin/users   { id }           重置密码，返回一次性临时密码
//   DELETE /api/admin/users?id=12              删除账号（连带成绩与错题）
import { json, requireLogin, readJson, randomHex, hashPassword } from '../_lib.js';

// 去掉容易看错的字符（0/O、1/l/I），方便口头或微信转告临时密码
const PWD_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function randomPassword(length = 8) {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i++) out += PWD_ALPHABET[buf[i] % PWD_ALPHABET.length];
  return out;
}

async function requireAdmin(context) {
  const denied = requireLogin(context);
  if (denied) return denied;
  if (!context.data.user || context.data.user.role !== 'admin') {
    return json({ error: '只有管理员才能管理账号' }, 403);
  }
  return null;
}

function parseIds(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.map(Number) : [];
  } catch {
    return [];
  }
}

// 这场考试是否发给这个用户
function examAppliesTo(exam, userId) {
  if (exam.audience !== 'pick') return true;
  return parseIds(exam.assignee_ids).includes(userId);
}

export async function onRequestGet(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { env } = context;

  const usersResult = await env.DB.prepare(
    `SELECT u.id, u.username, u.display_name, u.role, u.active, u.created_at,
            (SELECT COUNT(*) FROM runs r WHERE r.user_id = u.id AND r.submitted_at IS NOT NULL) AS exam_count,
            (SELECT MAX(r.submitted_at) FROM runs r WHERE r.user_id = u.id AND r.submitted_at IS NOT NULL) AS last_exam_at
       FROM users u
      ORDER BY u.id ASC`
  ).all();

  const examsResult = await env.DB.prepare(
    'SELECT id, audience, assignee_ids FROM exams WHERE active = 1'
  ).all();

  const doneResult = await env.DB.prepare(
    `SELECT DISTINCT user_id, exam_id FROM runs
      WHERE exam_id IS NOT NULL AND submitted_at IS NOT NULL`
  ).all();

  const exams = examsResult.results || [];
  const doneSet = new Set((doneResult.results || []).map((r) => `${r.user_id}:${r.exam_id}`));

  const items = (usersResult.results || []).map((u) => {
    const mine = exams.filter((e) => examAppliesTo(e, u.id));
    const done = mine.filter((e) => doneSet.has(`${u.id}:${e.id}`)).length;
    return {
      id: u.id,
      username: u.username,
      display_name: u.display_name || '',
      role: u.role,
      active: u.active,
      created_at: u.created_at,
      exam_count: u.exam_count || 0,
      last_exam_at: u.last_exam_at || null,
      exam_total: mine.length,
      exam_done: done,
    };
  });

  return json({ items });
}

export async function onRequestPatch(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env, data } = context;
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: '缺少用户编号' }, 400);
  if (id === data.user.id) return json({ error: '不能停用自己的账号' }, 400);

  const active = body.active ? 1 : 0;

  const target = await env.DB.prepare('SELECT id, role FROM users WHERE id = ?').bind(id).first();
  if (!target) return json({ error: '没有找到这个账号' }, 404);

  // 不能把最后一个管理员停用，否则没人能进后台
  if (!active && target.role === 'admin') {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1"
    ).first();
    if (row && row.n <= 1) return json({ error: '这是最后一个管理员，不能停用' }, 400);
  }

  await env.DB.prepare('UPDATE users SET active = ? WHERE id = ?').bind(active, id).run();

  // 停用后立刻清掉他的登录态，让他下一次请求就被踢出去
  if (!active) {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
  }

  return json({ ok: true, id, active });
}

export async function onRequestPost(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env } = context;
  const body = await readJson(request);
  if (!body || typeof body !== 'object') return json({ error: '请求格式错误' }, 400);

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ error: '缺少用户编号' }, 400);

  const target = await env.DB.prepare('SELECT id, username FROM users WHERE id = ?').bind(id).first();
  if (!target) return json({ error: '没有找到这个账号' }, 404);

  const tempPassword = randomPassword(8);
  const salt = randomHex(16);
  const hash = await hashPassword(tempPassword, salt);

  await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ? WHERE id = ?')
    .bind(hash, salt, id)
    .run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();

  return json({ ok: true, id, username: target.username, temp_password: tempPassword });
}

export async function onRequestDelete(context) {
  const denied = await requireAdmin(context);
  if (denied) return denied;

  const { request, env, data } = context;
  const url = new URL(request.url);
  const id = Number(url.searchParams.get('id'));

  if (!Number.isInteger(id) || id <= 0) return json({ error: '缺少用户编号' }, 400);
  if (id === data.user.id) return json({ error: '不能删除自己的账号' }, 400);

  const target = await env.DB.prepare('SELECT id, role, username FROM users WHERE id = ?').bind(id).first();
  if (!target) return json({ error: '没有找到这个账号' }, 404);

  if (target.role === 'admin') {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first();
    if (row && row.n <= 1) return json({ error: '这是最后一个管理员，不能删除' }, 400);
  }

  // 硬删除：连同这个人的成绩明细、答题记录、登录态一起清掉
  await env.DB.batch([
    env.DB.prepare('DELETE FROM answers WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM runs WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ]);

  return json({ ok: true, id, username: target.username });
}
