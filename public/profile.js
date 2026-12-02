// 个人主页：概览、待办考试、成绩、错题本、账号、用户管理（仅管理员）
(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    user: null,
    records: [],
    exams: [],
  };

  const TYPE_LABEL = { single: '单选题', multiple: '多选题', judge: '判断题' };
  const VIEWS = ['overview', 'exams', 'records', 'wrong', 'account', 'users'];

  // ---------- 小工具 ----------
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((key) => {
        const value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key === 'html') node.innerHTML = value;
        else if (typeof value === 'function' && key.slice(0, 2) === 'on') node[key.toLowerCase()] = value;
        else node.setAttribute(key, value === true ? '' : String(value));
      });
    }
    (children || []).forEach((child) => {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function showMsg(node, text, ok) {
    node.textContent = text || '';
    node.className = 'msg ' + (ok ? 'ok' : 'error');
  }

  async function api(url, options) {
    const res = await fetch(url, Object.assign({ credentials: 'same-origin' }, options || {}));
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (res.status === 401) {
      window.location.replace('/index.html');
      throw new Error('未登录');
    }
    if (!res.ok) throw new Error(data.error || '请求失败（' + res.status + '）');
    return data;
  }

  function formatTime(ms) {
    if (!ms) return '-';
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatDuration(seconds) {
    if (!seconds && seconds !== 0) return '-';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`;
  }

  function relativeTime(ms) {
    const diff = ms - Date.now();
    const abs = Math.abs(diff);
    const day = 86400000;
    const hour = 3600000;
    if (abs < hour) return diff > 0 ? `${Math.max(1, Math.round(abs / 60000))} 分钟后` : '刚刚';
    if (abs < day) return diff > 0 ? `${Math.round(abs / hour)} 小时后` : `${Math.round(abs / hour)} 小时前`;
    return diff > 0 ? `${Math.round(abs / day)} 天后` : `${Math.round(abs / day)} 天前`;
  }

  function barClass(rate) {
    if (rate < 60) return 'bar-fill low';
    if (rate < 80) return 'bar-fill mid';
    return 'bar-fill';
  }

  // ---------- 视图切换 ----------
  function switchView(name) {
    if (VIEWS.indexOf(name) === -1) name = 'overview';
    if (name === 'users' && (!state.user || state.user.role !== 'admin')) name = 'overview';

    document.querySelectorAll('.nav button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === name);
    });
    VIEWS.forEach((key) => {
      const node = $('view-' + key);
      if (node) node.hidden = key !== name;
    });

    if (name === 'overview') loadOverview();
    if (name === 'exams') loadExams();
    if (name === 'records') loadRecords();
    if (name === 'wrong') loadWrongBook();
    if (name === 'account') fillAccount();
    if (name === 'users') loadUsers();

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- 概览 ----------
  async function loadOverview() {
    try {
      const data = await api('/api/profile/stats');
      $('stat-count').textContent = String(data.exam_count || 0);
      $('stat-avg').textContent = String(data.avg_score || 0);
      $('stat-best').textContent = String(data.best_score || 0);
      $('stat-rate').innerHTML = `${data.correct_rate || 0}<small>%</small>`;
      $('stat-wrong').textContent = String(data.wrong_count || 0);

      const noticed = $('pending-notice');
      if (data.pending_exams > 0) {
        noticed.hidden = false;
        $('pending-text').textContent = `你有 ${data.pending_exams} 场考试还没完成，别错过截止时间。`;
        $('exam-dot').hidden = false;
      } else {
        noticed.hidden = true;
        $('exam-dot').hidden = true;
      }

      const box = $('category-bars');
      box.innerHTML = '';
      const list = data.categories || [];
      if (list.length === 0) {
        $('category-empty').hidden = false;
        return;
      }
      $('category-empty').hidden = true;

      list.forEach((item) => {
        box.appendChild(
          el('div', { class: 'bar-row' }, [
            el('div', { class: 'bar-head' }, [
              el('span', { text: item.name }),
              el('span', { class: 'muted', text: `${item.rate}%（${item.correct}/${item.total}）` }),
            ]),
            el('div', { class: 'bar' }, [el('div', { class: barClass(item.rate), style: `width:${item.rate}%` })]),
          ])
        );
      });
    } catch (err) {
      $('category-empty').hidden = false;
      $('category-empty').textContent = err.message || '加载失败';
    }
  }

  // ---------- 待办考试 ----------
  async function loadExams() {
    const list = $('exam-list');
    list.innerHTML = '';
    $('exam-empty').hidden = true;
    $('exam-summary').textContent = '加载中…';

    try {
      const data = await api('/api/exams');
      const items = data.items || [];
      state.exams = items;
      $('exam-summary').textContent = items.length
        ? `共 ${items.length} 场考试，其中 ${data.pending || 0} 场待完成`
        : '';
      $('exam-dot').hidden = !(data.pending > 0);

      if (items.length === 0) {
        $('exam-empty').hidden = false;
        return;
      }

      items.forEach((exam) => {
        const statusBadge =
          exam.status === 'done'
            ? el('span', { class: 'badge ' + (exam.score >= exam.pass_score ? 'ok' : 'err'), text: exam.score >= exam.pass_score ? '已通过' : '未通过' })
            : exam.status === 'expired'
              ? el('span', { class: 'badge', text: '已逾期' })
              : el('span', { class: 'badge ok', text: exam.status === 'started' ? '进行中' : '待考' });

        let action;
        if (exam.status === 'done') {
          action = el('span', {
            class: 'muted',
            text: `${exam.score} 分 · 答对 ${exam.correct}/${exam.total} · ${formatTime(exam.submitted_at)}`,
          });
        } else if (exam.status === 'expired') {
          action = el('span', { class: 'muted', text: '已过截止时间，不能再作答' });
        } else {
          const btn = el('button', {
            type: 'button',
            class: 'btn small primary',
            text: exam.status === 'started' ? '继续作答' : '开始考试',
            onclick: () => {
              window.location.href = '/app.html?exam=' + exam.id;
            },
          });
          action = btn;
        }

        list.appendChild(
          el('div', { class: 'exam-item ' + (exam.status === 'done' ? 'done' : exam.status === 'expired' ? 'expired' : '') }, [
            el('div', { class: 'row' }, [el('div', { class: 'exam-title grow', text: exam.title }), statusBadge]),
            exam.description ? el('div', { class: 'muted', style: 'margin:4px 0 8px', text: exam.description }) : null,
            el('div', { class: 'exam-meta' }, [
              el('span', { text: `${exam.question_count} 题` }),
              el('span', { text: `及格 ${exam.pass_score} 分` }),
              el('span', { text: `截止 ${formatTime(exam.deadline)}（${relativeTime(exam.deadline)}）` }),
            ]),
            el('div', { class: 'row' }, [action]),
          ])
        );
      });
    } catch (err) {
      $('exam-summary').textContent = err.message || '加载失败';
    }
  }

  // ---------- 我的成绩 ----------
  async function loadRecords() {
    const body = $('records-body');
    body.innerHTML = '';
    $('records-empty').hidden = true;

    try {
      const data = await api('/api/records');
      state.records = data.records || [];
      if (state.records.length === 0) {
        $('records-empty').hidden = false;
        return;
      }
      state.records.forEach((r) => {
        const isExam = r.mode === 'exam';
        body.appendChild(
          el('tr', {}, [
            el('td', { text: formatTime(r.submitted_at) }),
            el('td', { class: 'num' }, [
              el('span', { text: `${r.score} 分` }),
              isExam && r.on_time === false ? el('span', { class: 'badge', text: ' 逾期' }) : null,
            ]),
            el('td', { class: 'num', text: `${r.correct} / ${r.total}` }),
            el('td', { class: 'num', text: formatDuration(r.spent_seconds) }),
            el('td', { text: isExam ? r.exam_title || '考试' : '自由练习' }),
          ])
        );
      });
    } catch (err) {
      $('records-empty').hidden = false;
      $('records-empty').textContent = err.message || '加载失败';
    }
  }

  function exportRecords() {
    if (state.records.length === 0) {
      window.alert('还没有成绩可以导出');
      return;
    }
    const esc = (value) => {
      const text = String(value == null ? '' : value);
      return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    };
    const rows = [['交卷时间', '得分', '答对题数', '总题数', '用时(秒)', '类型', '是否通过', '是否按时']];
    state.records.forEach((r) => {
      const isExam = r.mode === 'exam';
      rows.push([
        formatTime(r.submitted_at),
        r.score,
        r.correct,
        r.total,
        r.spent_seconds,
        isExam ? r.exam_title || '考试' : '自由练习',
        isExam && r.passed !== null ? (r.passed ? '通过' : '未通过') : '',
        isExam && r.on_time !== null ? (r.on_time ? '按时' : '逾期') : '',
      ]);
    });

    // 开头加 BOM，Excel 打开中文才不会乱码
    const csv = '\uFEFF' + rows.map((row) => row.map(esc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const name = (state.user ? state.user.username : 'user') + '-成绩-' + new Date().toISOString().slice(0, 10) + '.csv';

    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  // ---------- 错题本 ----------
  async function loadWrongBook() {
    const list = $('wrong-list');
    list.innerHTML = '';
    $('wrong-empty').hidden = true;
    $('wrong-count').textContent = '加载中…';

    try {
      const data = await api('/api/wrongbook');
      const items = data.items || [];
      $('wrong-count').textContent = items.length ? `共 ${items.length} 道错题，按错误次数排序` : '';
      $('wrong-retry').disabled = items.length === 0;

      if (items.length === 0) {
        $('wrong-empty').hidden = false;
        return;
      }

      items.forEach((q) => {
        const optNodes = (q.options || []).map((opt) =>
          el('div', { class: 'opt' + (opt.key === q.answer ? ' correct' : '') }, [
            el('span', { text: `${opt.key}. ${opt.text}` }),
          ])
        );
        list.appendChild(
          el('div', { class: 'q-card' }, [
            el('div', { class: 'q-meta', text: `${TYPE_LABEL[q.type] || '题目'}${q.category ? ' · ' + q.category : ''} · 错 ${q.wrong_times} 次` }),
            el('div', { class: 'q-stem', text: q.stem }),
            el('div', {}, optNodes),
            el('div', { class: 'muted', style: 'margin-top:8px', text: `正确答案：${q.answer}` }),
            q.explanation ? el('div', { class: 'explain', text: '解析：' + q.explanation }) : null,
          ])
        );
      });
    } catch (err) {
      $('wrong-count').textContent = err.message || '加载失败';
    }
  }

  // ---------- 账号 ----------
  function fillAccount() {
    const user = state.user || {};
    $('acc-username').textContent = user.username || '-';
    $('acc-display').textContent = user.display_name || '（未填写）';
    $('acc-role').textContent = user.role === 'admin' ? '管理员' : '员工';
    $('acc-created').textContent = user.created_at ? formatTime(user.created_at) : '-';
  }

  async function changePassword() {
    const msg = $('pwd-msg');
    const oldPassword = $('pwd-old').value;
    const newPassword = $('pwd-new').value;
    const confirm = $('pwd-confirm').value;

    if (!oldPassword) return showMsg(msg, '请输入当前密码', false);
    if (newPassword.length < 6) return showMsg(msg, '新密码至少 6 位', false);
    if (newPassword !== confirm) return showMsg(msg, '两次输入的新密码不一致', false);
    if (newPassword === oldPassword) return showMsg(msg, '新密码不能和当前密码相同', false);

    $('pwd-submit').disabled = true;
    showMsg(msg, '正在保存…', true);

    try {
      await api('/api/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
      });
      $('pwd-old').value = '';
      $('pwd-new').value = '';
      $('pwd-confirm').value = '';
      showMsg(msg, '密码已修改，正在跳转到登录页…', true);
      setTimeout(() => window.location.replace('/index.html'), 1500);
    } catch (err) {
      showMsg(msg, err.message || '修改失败', false);
    } finally {
      $('pwd-submit').disabled = false;
    }
  }

  // ---------- 用户管理（仅管理员） ----------
  async function loadUsers() {
    const body = $('users-body');
    body.innerHTML = '';
    $('users-empty').hidden = true;
    $('users-msg').textContent = '';

    try {
      const data = await api('/api/admin/users');
      const items = data.items || [];
      if (items.length === 0) {
        $('users-empty').hidden = false;
        return;
      }

      items.forEach((user) => {
        const isSelf = state.user && user.id === state.user.id;

        const toggleBtn = el('button', {
          type: 'button',
          class: 'btn small',
          text: user.active ? '停用' : '启用',
        });
        toggleBtn.addEventListener('click', async () => {
          if (user.active && !window.confirm(`停用 ${user.username} 后，此人将立即无法登录，确定吗？`)) return;
          toggleBtn.disabled = true;
          try {
            await api('/api/admin/users', {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: user.id, active: !user.active }),
            });
            loadUsers();
          } catch (err) {
            showMsg($('users-msg'), err.message || '操作失败', false);
            toggleBtn.disabled = false;
          }
        });

        const resetBtn = el('button', { type: 'button', class: 'btn small', text: '重置密码' });
        resetBtn.addEventListener('click', async () => {
          if (!window.confirm(`重置 ${user.username} 的密码？对方的旧密码会立即失效。`)) return;
          resetBtn.disabled = true;
          try {
            const result = await api('/api/admin/users', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: user.id }),
            });
            let copied = false;
            try {
              await navigator.clipboard.writeText(result.temp_password);
              copied = true;
            } catch {
              copied = false;
            }
            showMsg(
              $('users-msg'),
              `${user.username} 的临时密码：${result.temp_password}${copied ? '（已复制到剪贴板）' : '（请手动记下）'}，请立即转告本人`,
              true
            );
          } catch (err) {
            showMsg($('users-msg'), err.message || '重置失败', false);
          } finally {
            resetBtn.disabled = false;
          }
        });

        const delBtn = el('button', { type: 'button', class: 'btn small danger', text: '删除' });
        delBtn.addEventListener('click', async () => {
          const typed = window.prompt(
            `删除后该账号的全部成绩和错题都会消失，且无法恢复。\n请输入登录名「${user.username}」确认：`
          );
          if (typed === null) return;
          if (typed.trim() !== user.username) {
            showMsg($('users-msg'), '输入的登录名不一致，已取消删除', false);
            return;
          }
          delBtn.disabled = true;
          try {
            await api('/api/admin/users?id=' + user.id, { method: 'DELETE' });
            loadUsers();
          } catch (err) {
            showMsg($('users-msg'), err.message || '删除失败', false);
            delBtn.disabled = false;
          }
        });

        body.appendChild(
          el('tr', {}, [
            el('td', { text: user.username }),
            el('td', { text: user.display_name || '' }),
            el('td', { text: user.role === 'admin' ? '管理员' : '员工' }),
            el('td', {}, [el('span', { class: 'badge ' + (user.active ? 'ok' : 'err'), text: user.active ? '正常' : '已停用' })]),
            el('td', { class: 'num', text: String(user.exam_count || 0) }),
            el('td', { class: 'num', text: user.exam_total ? `${user.exam_done}/${user.exam_total}` : '-' }),
            el('td', { class: 'num', text: user.last_exam_at ? formatTime(user.last_exam_at) : '-' }),
            el('td', { class: 'ops-cell' }, [
              isSelf
                ? el('span', { class: 'muted', text: '当前账号' })
                : el('div', { class: 'user-ops' }, [toggleBtn, resetBtn, delBtn]),
            ]),
          ])
        );
      });
    } catch (err) {
      $('users-empty').hidden = false;
      $('users-empty').textContent = err.message || '加载失败';
    }
  }

  // ---------- 初始化 ----------
  async function init() {
    try {
      const me = await api('/api/me');
      if (!me.user) {
        window.location.replace('/index.html');
        return;
      }
      state.user = me.user;
      $('who').textContent = (me.user.display_name || me.user.username) + (me.user.role === 'admin' ? '（管理员）' : '');
      if (me.user.role === 'admin') {
        $('admin-link').classList.remove('hidden');
        $('users-tab').hidden = false;
      }
    } catch {
      return;
    }

    document.querySelectorAll('.nav button').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    $('pending-go').addEventListener('click', () => switchView('exams'));
    $('exam-refresh').addEventListener('click', loadExams);
    $('wrong-refresh').addEventListener('click', loadWrongBook);
    $('wrong-retry').addEventListener('click', () => {
      window.location.href = '/app.html?from=wrong';
    });
    $('export-records').addEventListener('click', exportRecords);
    $('pwd-submit').addEventListener('click', changePassword);
    $('users-refresh').addEventListener('click', loadUsers);
    $('logout-btn').addEventListener('click', async () => {
      try {
        await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      } catch {
        /* 忽略 */
      }
      window.location.replace('/index.html');
    });

    // 支持 /profile.html#exams 这种直达某个标签的链接
    const hash = (window.location.hash || '').replace('#', '');
    switchView(VIEWS.indexOf(hash) !== -1 ? hash : 'overview');
  }

  init();
})();
