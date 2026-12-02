// 个人主页：概览、待办考试、成绩、错题本、账号、用户成绩与用户管理（仅管理员）
(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    user: null,
    records: [],
    exams: [],
  };

  const TYPE_LABEL = { single: '单选题', multiple: '多选题', judge: '判断题' };
  const VIEWS = ['overview', 'exams', 'records', 'wrong', 'account', 'scores', 'users'];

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
    const isAdminView = name === 'users' || name === 'scores';
    if (isAdminView && (!state.user || state.user.role !== 'admin')) name = 'overview';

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
    if (name === 'scores') loadScores();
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

  // ---------- 用户成绩（仅管理员） ----------
  const SCORE_SUBS = ['summary', 'exam', 'records'];

  const scoreState = {
    sub: 'summary',
    filtersLoaded: false,
    filtersPromise: null,
    summary: [],
    exam: null,
    records: [],
    details: {},
  };

  // 分数着色：低于 60 红、60-79 橙、80 以上绿
  function scoreClass(value) {
    if (value === null || value === undefined) return 'score-none';
    if (value < 60) return 'score-low';
    if (value < 80) return 'score-mid';
    return 'score-good';
  }

  function scoreText(value) {
    return value === null || value === undefined ? '-' : String(value);
  }

  function csvEscape(value) {
    const text = String(value === null || value === undefined ? '' : value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  // 导出 CSV：开头加 BOM，Excel 双击打开中文才不会乱码
  function downloadCsv(filename, rows) {
    const csv = '\uFEFF' + rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function todayText() {
    return new Date().toISOString().slice(0, 10);
  }

  // 三个页签共用的两个下拉框：考试列表和人员列表。只在第一次（或点刷新）时填，
  // 免得用户选好的项目被反复重置。只列还没取消的考试，最新的排在最上面。
  function applyScoreFilters(filters) {
    if (!filters || scoreState.filtersLoaded) return;
    scoreState.filtersLoaded = true;

    const exams = filters.exams || [];
    const users = filters.users || [];

    const examSelect = $('exam-select');
    examSelect.innerHTML = '';
    const liveExams = exams.filter((e) => e.active);
    if (liveExams.length === 0) {
      examSelect.appendChild(el('option', { value: '', text: '还没有发布过考试' }));
    } else {
      liveExams.forEach((e) => {
        examSelect.appendChild(
          el('option', {
            value: String(e.id),
            text: e.title + '（截止 ' + formatTime(e.deadline) + '）',
          })
        );
      });
    }

    const recExam = $('rec-exam');
    recExam.innerHTML = '';
    recExam.appendChild(el('option', { value: '', text: '全部考试与练习' }));
    recExam.appendChild(el('option', { value: '0', text: '只看自由练习' }));
    exams.forEach((e) => {
      recExam.appendChild(
        el('option', {
          value: String(e.id),
          text: '考试：' + e.title + (e.active ? '' : '（已取消）'),
        })
      );
    });

    const recUser = $('rec-user');
    recUser.innerHTML = '';
    recUser.appendChild(el('option', { value: '', text: '全部人员' }));
    users.forEach((u) => {
      recUser.appendChild(
        el('option', {
          value: String(u.id),
          text: (u.display_name || u.username) + (u.active ? '' : '（已停用）'),
        })
      );
    });
  }

  // 下拉框准备好才继续往下走：否则第一次进「按考试成绩单」时还没得选
  async function ensureScoreFilters() {
    if (scoreState.filtersLoaded) return;
    if (!scoreState.filtersPromise) {
      scoreState.filtersPromise = api('/api/admin/scores?view=summary&sort=id')
        .then((data) => {
          applyScoreFilters(data.filters);
          return data;
        })
        .catch((err) => {
          scoreState.filtersPromise = null;
          throw err;
        });
    }
    await scoreState.filtersPromise;
  }

  function loadScores() {
    setScoreSub(scoreState.sub || 'summary');
  }

  async function setScoreSub(name) {
    if (SCORE_SUBS.indexOf(name) === -1) name = 'summary';
    scoreState.sub = name;

    document.querySelectorAll('#score-tabs .tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.sub === name);
    });
    $('sub-summary').hidden = name !== 'summary';
    $('sub-exam').hidden = name !== 'exam';
    $('sub-records').hidden = name !== 'records';

    try {
      await ensureScoreFilters();
    } catch {
      /* 具体的错误在各自的加载函数里显示 */
    }

    if (name === 'summary') loadScoreSummary();
    if (name === 'exam') loadScoreExam();
    if (name === 'records') loadScoreRecords();
  }

  // 每人汇总
  async function loadScoreSummary() {
    const body = $('sum-body');
    body.innerHTML = '';
    $('sum-empty').hidden = true;
    $('sum-stats').textContent = '加载中…';
    $('scores-msg').textContent = '';

    try {
      const data = await api('/api/admin/scores?view=summary&sort=' + encodeURIComponent($('sum-sort').value));
      applyScoreFilters(data.filters);

      const keyword = ($('sum-search').value || '').trim().toLowerCase();
      const all = data.items || [];
      const total = all.length;
      const items = keyword
        ? all.filter((i) => {
            const name = String(i.display_name || '').toLowerCase();
            const login = String(i.username || '').toLowerCase();
            return name.indexOf(keyword) !== -1 || login.indexOf(keyword) !== -1;
          })
        : all;

      scoreState.summary = items;

      const stats = data.stats || {};
      $('sum-stats').textContent = total
        ? `共 ${total} 个账号（在用 ${stats.active_count} 个）· 交过卷 ${stats.joined_count} 人 · 从未作答 ${stats.never_count} 人 · 整体平均分 ${scoreText(stats.avg_score)}` +
          (keyword ? ` · 已按「${keyword}」筛出 ${items.length} 人` : '')
        : '';

      if (items.length === 0) {
        $('sum-empty').hidden = false;
        $('sum-empty').textContent = total === 0 ? '还没有员工账号。' : '没有匹配的人，换个关键字试试。';
        return;
      }

      items.forEach((item) => {
        body.appendChild(
          el('tr', { class: item.active ? '' : 'inactive-user' }, [
            el('td', { text: item.display_name || '（未填姓名）' }),
            el('td', { text: item.username }),
            el('td', {}, [
              el('span', { class: 'badge ' + (item.active ? 'ok' : 'err'), text: item.active ? '正常' : '已停用' }),
            ]),
            el('td', { class: 'num', text: String(item.attempts) }),
            el('td', { class: 'num ' + scoreClass(item.avg_score), text: scoreText(item.avg_score) }),
            el('td', { class: 'num ' + scoreClass(item.best_score), text: scoreText(item.best_score) }),
            el('td', { class: 'num ' + scoreClass(item.worst_score), text: scoreText(item.worst_score) }),
            el('td', { class: 'num ' + scoreClass(item.last_score), text: scoreText(item.last_score) }),
            el('td', { class: 'num', text: item.last_at ? formatTime(item.last_at) : '-' }),
          ])
        );
      });
    } catch (err) {
      $('sum-stats').textContent = '';
      showMsg($('scores-msg'), err.message || '加载失败', false);
    }
  }

  // 按考试成绩单
  async function loadScoreExam() {
    const body = $('exam-score-body');
    body.innerHTML = '';
    scoreState.exam = null;
    $('exam-score-empty').hidden = true;
    $('exam-score-stats').textContent = '';

    const examId = $('exam-select').value;
    if (!examId) {
      $('exam-score-empty').hidden = false;
      $('exam-score-empty').textContent = '还没有发布过考试，先去「题库管理 → 考试管理」发布一场。';
      return;
    }

    $('exam-score-stats').textContent = '加载中…';
    $('scores-msg').textContent = '';

    try {
      const data = await api('/api/admin/scores?view=exam&exam_id=' + encodeURIComponent(examId));
      applyScoreFilters(data.filters);
      scoreState.exam = data;

      const exam = data.exam || {};
      const stats = data.stats || {};
      $('exam-score-stats').textContent =
        `《${exam.title}》· ${exam.question_count} 题 · 及格 ${exam.pass_score} 分 · ` +
        `应考 ${stats.should_count} 人 · 已考 ${stats.done_count} 人（完成率 ${stats.done_rate}%）· ` +
        `通过 ${stats.passed_count} 人（通过率 ${stats.pass_rate}%）` +
        (exam.cancelled ? ' · 这场考试已被取消' : '');

      const participants = data.participants || [];
      if (participants.length === 0) {
        $('exam-score-empty').hidden = false;
        $('exam-score-empty').textContent = '这场考试没有应考人员。';
        return;
      }

      const STATUS = {
        passed: { text: '已通过', cls: 'ok' },
        failed: { text: '未通过', cls: 'err' },
        pending: { text: '待考', cls: '' },
        missing: { text: '未参加', cls: 'err' },
      };

      participants.forEach((p) => {
        const st = STATUS[p.status] || STATUS.pending;
        body.appendChild(
          el('tr', { class: p.inactive ? 'inactive-user' : '' }, [
            el('td', { text: p.display_name || '（未填姓名）' }),
            el('td', { text: p.username }),
            el('td', {}, [el('span', { class: 'badge ' + st.cls, text: st.text })]),
            el('td', { class: 'num ' + scoreClass(p.score), text: scoreText(p.score) }),
            el('td', { class: 'num', text: p.total === null || p.total === undefined ? '-' : `${p.correct} / ${p.total}` }),
            el('td', { class: 'num', text: p.spent_seconds === null ? '-' : formatDuration(p.spent_seconds) }),
            el('td', { class: 'num', text: p.submitted_at ? formatTime(p.submitted_at) : '-' }),
            el('td', { class: 'num', text: p.on_time === null ? '-' : p.on_time ? '按时' : '逾期' }),
          ])
        );
      });
    } catch (err) {
      $('exam-score-stats').textContent = '';
      showMsg($('scores-msg'), err.message || '加载失败', false);
    }
  }

  // 全部交卷明细
  async function loadScoreRecords() {
    const body = $('rec-body');
    body.innerHTML = '';
    scoreState.records = [];
    scoreState.details = {};
    $('rec-empty').hidden = true;
    $('rec-stats').textContent = '加载中…';
    $('scores-msg').textContent = '';

    const params = new URLSearchParams();
    params.set('view', 'records');
    if ($('rec-exam').value !== '') params.set('exam_id', $('rec-exam').value);
    if ($('rec-user').value !== '') params.set('user_id', $('rec-user').value);
    params.set('sort', $('rec-sort').value);

    try {
      const data = await api('/api/admin/scores?' + params.toString());
      applyScoreFilters(data.filters);
      scoreState.records = data.items || [];

      const stats = data.stats || {};
      $('rec-stats').textContent = scoreState.records.length
        ? `共 ${stats.count} 条交卷记录：考试 ${stats.exam_count} 条（通过 ${stats.passed_count} 条），自由练习 ${stats.practice_count} 条` +
          (data.truncated ? ' · 记录太多，只显示最近 1000 条，请用上面的筛选缩小范围' : '')
        : '';

      if (scoreState.records.length === 0) {
        $('rec-empty').hidden = false;
        return;
      }

      scoreState.records.forEach((r) => {
        const isExam = r.exam_id !== null && r.exam_id !== undefined;

        const resultCell = isExam
          ? el('td', {}, [
              el('span', { class: 'badge ' + (r.passed ? 'ok' : 'err'), text: r.passed ? '通过' : '未通过' }),
              r.on_time === false ? el('span', { class: 'badge', text: ' 逾期' }) : null,
            ])
          : el('td', {}, [el('span', { class: 'badge', text: '练习' })]);

        const toggleCell = el('td', {}, [el('span', { class: 'muted', text: '点开看逐题 ▾' })]);

        const row = el('tr', { class: 'row-toggle' + (r.user_active ? '' : ' inactive-user') }, [
          el('td', {}, [
            el('span', { text: r.display_name || r.username }),
            r.display_name ? el('span', { class: 'muted', text: ' ' + r.username }) : null,
          ]),
          el('td', { class: 'num', text: formatTime(r.submitted_at) }),
          el('td', { text: isExam ? r.exam_title || '考试' : '自由练习' }),
          el('td', { class: 'num ' + scoreClass(r.score), text: String(r.score) }),
          el('td', { class: 'num', text: `${r.correct} / ${r.total}` }),
          el('td', { class: 'num', text: formatDuration(r.spent_seconds) }),
          resultCell,
          toggleCell,
        ]);

        const detailRow = el('tr', { class: 'detail-row', hidden: true }, [
          el('td', { colspan: '8' }, [el('div', { class: 'muted', text: '加载中…' })]),
        ]);

        row.addEventListener('click', () => toggleRunDetail(r, toggleCell, detailRow));
        body.appendChild(row);
        body.appendChild(detailRow);
      });
    } catch (err) {
      $('rec-stats').textContent = '';
      showMsg($('scores-msg'), err.message || '加载失败', false);
    }
  }

  // 展开 / 收起某一次交卷的逐题明细
  async function toggleRunDetail(record, toggleCell, detailRow) {
    const label = toggleCell.firstChild;
    if (!detailRow.hidden) {
      detailRow.hidden = true;
      label.textContent = '点开看逐题 ▾';
      return;
    }

    detailRow.hidden = false;
    label.textContent = '收起 ▴';

    if (scoreState.details[record.run_id]) {
      renderRunDetail(detailRow.firstChild, scoreState.details[record.run_id]);
      return;
    }

    const cell = detailRow.firstChild;
    cell.innerHTML = '';
    cell.appendChild(el('div', { class: 'muted', text: '加载中…' }));

    try {
      const data = await api('/api/admin/scores?view=run&run_id=' + encodeURIComponent(record.run_id));
      scoreState.details[record.run_id] = data;
      renderRunDetail(cell, data);
    } catch (err) {
      cell.innerHTML = '';
      cell.appendChild(el('div', { class: 'muted', text: err.message || '加载失败' }));
    }
  }

  function renderRunDetail(cell, data) {
    cell.innerHTML = '';
    const run = data.run || {};
    const items = data.items || [];

    cell.appendChild(
      el('div', { class: 'muted', style: 'margin:8px 0' }, [
        el('span', {
          text:
            `${run.display_name || run.username} · ${formatTime(run.submitted_at)} · ${run.score} 分` +
            `（答对 ${run.correct}/${run.total}）· ${run.mode === 'exam' ? run.exam_title || '考试' : '自由练习'}`,
        }),
      ])
    );

    if (items.length === 0) {
      cell.appendChild(el('div', { class: 'muted', text: '这次交卷没有留下逐题记录。' }));
      return;
    }

    // 把 'ABD' 这种字母串翻译成「A. 选项文字  B. 选项文字」
    const describe = (item, keys) => {
      if (!keys) return '（未作答）';
      const map = new Map((item.options || []).map((o) => [o.key, o.text]));
      return String(keys)
        .split('')
        .map((k) => (map.has(k) ? `${k}. ${map.get(k)}` : k))
        .join('　');
    };

    items.forEach((item, index) => {
      cell.appendChild(
        el('div', { class: 'rd-item' }, [
          el('div', {
            class: 'q-meta',
            text: `${index + 1}. ${TYPE_LABEL[item.type] || '题目'}${item.category ? ' · ' + item.category : ''}`,
          }),
          el('div', { class: 'rd-stem', text: item.stem }),
          el('div', { class: 'rd-answers' }, [
            el('span', { text: '他选了：' }),
            el('span', { class: item.is_correct ? 'ok' : 'err', text: describe(item, item.user_answer) }),
            el('span', { text: '　正确答案：' }),
            el('span', { class: 'ok', text: describe(item, item.right_answer) }),
            el('span', { text: '　' }),
            el('span', { class: 'badge ' + (item.is_correct ? 'ok' : 'err'), text: item.is_correct ? '答对' : '答错' }),
          ]),
          item.explanation ? el('div', { class: 'explain', text: '解析：' + item.explanation }) : null,
        ])
      );
    });
  }

  function exportScoreSummary() {
    if (scoreState.summary.length === 0) {
      window.alert('还没有数据可以导出');
      return;
    }
    const rows = [['姓名', '登录名', '状态', '交卷次数', '平均分', '最高分', '最低分', '最近一次得分', '最近交卷时间']];
    scoreState.summary.forEach((i) => {
      rows.push([
        i.display_name || '',
        i.username,
        i.active ? '正常' : '已停用',
        i.attempts,
        scoreText(i.avg_score).replace('-', ''),
        scoreText(i.best_score).replace('-', ''),
        scoreText(i.worst_score).replace('-', ''),
        scoreText(i.last_score).replace('-', ''),
        i.last_at ? formatTime(i.last_at) : '',
      ]);
    });
    downloadCsv('用户成绩-每人汇总-' + todayText() + '.csv', rows);
  }

  function exportScoreExam() {
    const data = scoreState.exam;
    if (!data || !data.participants || data.participants.length === 0) {
      window.alert('还没有数据可以导出');
      return;
    }
    const STATUS_TEXT = { passed: '已通过', failed: '未通过', pending: '待考', missing: '未参加' };
    const rows = [
      ['考试名称', '姓名', '登录名', '状态', '得分', '答对题数', '总题数', '用时(秒)', '交卷时间', '是否按时'],
    ];
    data.participants.forEach((p) => {
      rows.push([
        data.exam.title,
        p.display_name || '',
        p.username,
        STATUS_TEXT[p.status] || '待考',
        p.score === null ? '' : p.score,
        p.correct === null ? '' : p.correct,
        p.total === null ? '' : p.total,
        p.spent_seconds === null ? '' : p.spent_seconds,
        p.submitted_at ? formatTime(p.submitted_at) : '',
        p.on_time === null ? '' : p.on_time ? '按时' : '逾期',
      ]);
    });
    downloadCsv('用户成绩-考试成绩单-' + todayText() + '.csv', rows);
  }

  function exportScoreRecords() {
    if (scoreState.records.length === 0) {
      window.alert('还没有数据可以导出');
      return;
    }
    const rows = [
      ['姓名', '登录名', '交卷时间', '类型', '得分', '答对题数', '总题数', '用时(秒)', '是否通过', '是否按时'],
    ];
    scoreState.records.forEach((r) => {
      const isExam = r.exam_id !== null && r.exam_id !== undefined;
      rows.push([
        r.display_name || '',
        r.username,
        formatTime(r.submitted_at),
        isExam ? r.exam_title || '考试' : '自由练习',
        r.score,
        r.correct,
        r.total,
        r.spent_seconds,
        isExam && r.passed !== null ? (r.passed ? '通过' : '未通过') : '',
        isExam && r.on_time !== null ? (r.on_time ? '按时' : '逾期') : '',
      ]);
    });
    downloadCsv('用户成绩-交卷明细-' + todayText() + '.csv', rows);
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
        $('scores-tab').hidden = false;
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

    // 用户成绩：页签切换、筛选、排序、导出
    $('scores-refresh').addEventListener('click', () => {
      scoreState.filtersLoaded = false;
      scoreState.filtersPromise = null;
      scoreState.details = {};
      loadScores();
    });
    document.querySelectorAll('#score-tabs .tab').forEach((btn) => {
      btn.addEventListener('click', () => setScoreSub(btn.dataset.sub));
    });
    let sumSearchTimer = null;
    $('sum-search').addEventListener('input', () => {
      clearTimeout(sumSearchTimer);
      sumSearchTimer = setTimeout(loadScoreSummary, 250);
    });
    $('sum-sort').addEventListener('change', loadScoreSummary);
    $('exam-select').addEventListener('change', loadScoreExam);
    $('rec-exam').addEventListener('change', loadScoreRecords);
    $('rec-user').addEventListener('change', loadScoreRecords);
    $('rec-sort').addEventListener('change', loadScoreRecords);
    $('sum-export').addEventListener('click', exportScoreSummary);
    $('exam-export').addEventListener('click', exportScoreExam);
    $('rec-export').addEventListener('click', exportScoreRecords);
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
