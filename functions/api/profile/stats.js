// GET /api/profile/stats  个人主页的概览数据：总分览 + 各分类正确率 + 待办考试数
import { json, requireLogin } from '../_lib.js';

function parseIds(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list) ? list.map(Number) : [];
  } catch {
    return [];
  }
}

export async function onRequestGet(context) {
  const denied = requireLogin(context);
  if (denied) return denied;

  const { env, data } = context;
  const userId = data.user.id;

  const summary = await env.DB.prepare(
    `SELECT COUNT(*) AS exam_count,
            COALESCE(MAX(score), 0) AS best_score,
            COALESCE(ROUND(AVG(score)), 0) AS avg_score,
            COALESCE(SUM(correct), 0) AS correct_sum,
            COALESCE(SUM(total), 0) AS total_sum
       FROM runs
      WHERE user_id = ? AND submitted_at IS NOT NULL`
  )
    .bind(userId)
    .first();

  const wrongRow = await env.DB.prepare(
    'SELECT COUNT(DISTINCT question_id) AS n FROM answers WHERE user_id = ? AND is_correct = 0'
  )
    .bind(userId)
    .first();

  // 按分类统计正确率：只统计题库里还存在的题
  const catResult = await env.DB.prepare(
    `SELECT COALESCE(NULLIF(q.category, ''), '未分类') AS name,
            COUNT(*) AS total,
            SUM(a.is_correct) AS correct
       FROM answers a
       JOIN questions q ON q.id = a.question_id
      WHERE a.user_id = ?
      GROUP BY name
      ORDER BY total DESC`
  )
    .bind(userId)
    .all();

  const categories = (catResult.results || []).map((r) => {
    const total = r.total || 0;
    const correct = r.correct || 0;
    return {
      name: r.name,
      total,
      correct,
      rate: total > 0 ? Math.round((correct / total) * 100) : 0,
    };
  });

  // 待办考试：还没交卷、且没到截止时间的
  const examResult = await env.DB.prepare(
    'SELECT id, audience, assignee_ids, deadline FROM exams WHERE active = 1'
  ).all();

  const doneResult = await env.DB.prepare(
    'SELECT DISTINCT exam_id FROM runs WHERE user_id = ? AND exam_id IS NOT NULL AND submitted_at IS NOT NULL'
  )
    .bind(userId)
    .all();
  const doneSet = new Set((doneResult.results || []).map((r) => r.exam_id));

  const now = Date.now();
  const pending = (examResult.results || []).filter((e) => {
    if (doneSet.has(e.id)) return false;
    if (e.audience === 'pick' && !parseIds(e.assignee_ids).includes(userId)) return false;
    return e.deadline > now;
  }).length;

  const totalSum = summary ? summary.total_sum || 0 : 0;
  const correctSum = summary ? summary.correct_sum || 0 : 0;

  return json({
    exam_count: summary ? summary.exam_count || 0 : 0,
    avg_score: summary ? summary.avg_score || 0 : 0,
    best_score: summary ? summary.best_score || 0 : 0,
    correct_rate: totalSum > 0 ? Math.round((correctSum / totalSum) * 100) : 0,
    answered_total: totalSum,
    wrong_count: wrongRow ? wrongRow.n || 0 : 0,
    pending_exams: pending,
    categories,
  });
}
