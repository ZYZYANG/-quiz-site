// 答题主页：抽题、作答、交卷、成绩、错题本
(function () {
  const $ = (id) => document.getElementById(id);

  const state = {
    user: null,
    run: null, // { run_id, questions: [...] }
    busy: false,
  };

  const TYPE_LABEL = { single: '单选题', multiple: '多选题', judge: '判断题' };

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

  // ---------- 视图切换 ----------
  function switchView(name) {
    document.querySelectorAll('.nav button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === name);
    });
    ['quiz', 'records', 'wrong'].forEach((key) => {
      $('view-' + key).hidden = key !== name;
    });
    if (name === 'records') loadRecords();
    if (name === 'wrong') loadWrongBook();
  }

  // ---------- 抽题 ----------
  async function startQuiz() {
    const msg = $('quiz-msg');
    if (state.busy) return;
    state.busy = true;
    $('start-btn').disabled = true;
    showMsg(msg, '正在抽题…', true);

    try {
      const count = $('count-select').value;
      const category = $('category-select').value;
      const query = new URLSearchParams({ count });
      if (category) query.set('category', category);
      const data = await api('/api/quiz?' + query.toString());
      state.run = data;
      renderQuiz();
      $('quiz-msg').textContent = '';
    } catch (err) {
      showMsg(msg, err.message || '抽题失败', false);
    } finally {
      state.busy = false;
      $('start-btn').disabled = false;
    }
  }

  function renderQuiz() {
    const list = $('question-list');
    list.innerHTML = '';
    $('quiz-area').hidden = false;
    $('setup-card').hidden = true;
    $('result-area').hidden = true;
    $('submit-msg').textContent = '';
    $('quiz-progress').textContent = `共 ${state.run.questions.length} 题`;

    state.run.questions.forEach((q, index) => {
      const options = Array.isArray(q.options) && q.options.length
        ? q.options
        : [
            { key: 'T', text: '正确' },
            { key: 'F', text: '错误' },
          ];

      const inputType = q.type === 'multiple' ? 'checkbox' : 'radio';
      const optNodes = options.map((opt) => {
        const input = el('input', {
          type: inputType,
          name: 'q-' + q.id,
          value: opt.key,
        });
        const label = el('label', { class: 'opt' }, [input, el('span', { text: `${opt.key}. ${opt.text}` })]);
        input.addEventListener('change', () => {
          // 单选和复选框都用同一套高亮逻辑：哪个被勾上就高亮哪个
          const group = label.parentNode;
          group.querySelectorAll('.opt').forEach((node) => {
            const box = node.querySelector('input');
            node.classList.toggle('picked', !!(box && box.checked));
          });
        });
        return label;
      });

      list.appendChild(
        el('div', { class: 'q-card' }, [
          el('div', { class: 'q-meta', text: `${index + 1}. ${TYPE_LABEL[q.type] || '题目'}${q.category ? ' · ' + q.category : ''}` }),
          el('div', { class: 'q-stem', text: q.stem }),
          el('div', { class: 'opts' }, optNodes),
        ])
      );
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function collectAnswers() {
    const answers = [];
    state.run.questions.forEach((q) => {
      const inputs = document.querySelectorAll(`input[name="q-${q.id}"]:checked`);
      const value = Array.from(inputs).map((i) => i.value).sort().join('');
      answers.push({ question_id: q.id, choice: value });
    });
    return answers;
  }

  async function submitQuiz() {
    const msg = $('submit-msg');
    if (state.busy) return;

    const answers = collectAnswers();
    const unanswered = answers.filter((a) => !a.choice).length;
    if (unanswered > 0) {
      if (!window.confirm(`还有 ${unanswered} 题没作答，确定要交卷吗？`)) return;
    } else if (!window.confirm('确定交卷吗？交卷后不能再修改。')) {
      return;
    }

    state.busy = true;
    $('submit-btn').disabled = true;
    showMsg(msg, '正在判分…', true);

    try {
      const result = await api('/api/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ run_id: state.run.run_id, answers }),
      });
      renderResult(result);
    } catch (err) {
      showMsg(msg, err.message || '交卷失败', false);
    } finally {
      state.busy = false;
      $('submit-btn').disabled = false;
    }
  }

  function renderResult(result) {
    const area = $('result-area');
    area.innerHTML = '';
    $('quiz-area').hidden = true;
    $('setup-card').hidden = false;
    area.hidden = false;

    const passText = result.score >= 60 ? '及格' : '未及格';
    const passClass = result.score >= 60 ? 'ok' : 'err';

    area.appendChild(
      el('div', { class: 'card' }, [
        el('div', { class: 'result-head' }, [
          el('div', { class: 'score-big', text: String(result.score) }),
          el('div', {}, [
            el('div', { text: '分' , class: 'muted' }),
            el('div', { class: 'row', style: 'margin-top:6px' }, [
              el('span', { class: 'badge ' + passClass, text: passText }),
              el('span', { class: 'badge', text: `答对 ${result.correct} / ${result.total}` }),
            ]),
          ]),
          el('div', { class: 'grow' }),
          el('button', {
            type: 'button',
            class: 'btn small',
            text: '再来一次',
            onclick: () => {
              area.hidden = true;
              window.scrollTo({ top: 0, behavior: 'smooth' });
            },
          }),
        ]),
      ])
    );

    const reviewCard = el('div', { class: 'card' }, [el('h2', { text: '答案与解析' })]);
    result.review.forEach((item, index) => {
      const options = item.options || [];
      const optNodes = options.map((opt) =>
        el('div', {
          class: 'opt ' + (opt.key === item.right_answer ? 'correct' : ''),
        }, [el('span', { text: `${opt.key}. ${opt.text}` })])
      );

      reviewCard.appendChild(
        el('div', { class: 'review-item' }, [
          el('div', { class: 'row' }, [
            el('span', { class: 'badge ' + (item.correct ? 'ok' : 'err'), text: item.correct ? '答对' : '答错' }),
            el('span', { class: 'muted', text: `第 ${index + 1} 题` }),
          ]),
          el('div', { class: 'q-stem', style: 'margin-top:8px', text: item.stem }),
          el('div', { class: 'muted' }, [
            el('div', { text: `你的答案：${item.your_answer || '（未作答）'}` }),
            el('div', { text: `正确答案：${item.right_answer}` }),
          ]),
          optNodes.length ? el('div', { style: 'margin-top:8px' }, optNodes) : null,
          item.explanation ? el('div', { class: 'explain', text: '解析：' + item.explanation }) : null,
        ])
      );
    });

    area.appendChild(reviewCard);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    state.run = null;
  }

  // ---------- 成绩记录 ----------
  async function loadRecords() {
    const body = $('records-body');
    body.innerHTML = '';
    $('records-empty').hidden = true;
    try {
      const data = await api('/api/records');
      if (!data.records || data.records.length === 0) {
        $('records-empty').hidden = false;
        return;
      }
      data.records.forEach((r) => {
        body.appendChild(
          el('tr', {}, [
            el('td', { text: formatTime(r.submitted_at) }),
            el('td', { text: `${r.score} 分`, class: 'num' }),
            el('td', { text: `${r.correct} / ${r.total}`, class: 'num' }),
            el('td', { text: formatDuration(r.spent_seconds), class: 'num' }),
          ])
        );
      });
    } catch (err) {
      $('records-empty').hidden = false;
      $('records-empty').textContent = err.message || '加载失败';
    }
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
      if (me.user.role === 'admin') $('admin-link').classList.remove('hidden');
    } catch {
      return;
    }

    // 分类下拉框
    try {
      const data = await api('/api/categories');
      const select = $('category-select');
      (data.items || []).forEach((item) => {
        select.appendChild(el('option', { value: item.name, text: `${item.name}（${item.count} 题）` }));
      });
    } catch {
      /* 分类加载失败不影响答题 */
    }

    document.querySelectorAll('.nav button').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    $('start-btn').addEventListener('click', startQuiz);
    $('submit-btn').addEventListener('click', submitQuiz);
    $('quit-btn').addEventListener('click', () => {
      if (!window.confirm('放弃本次答题？已作答的内容不会保存。')) return;
      state.run = null;
      $('quiz-area').hidden = true;
      $('setup-card').hidden = false;
      $('question-list').innerHTML = '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('wrong-refresh').addEventListener('click', loadWrongBook);
    $('logout-btn').addEventListener('click', async () => {
      try {
        await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      } catch {
        /* 忽略 */
      }
      window.location.replace('/index.html');
    });
  }

  init();
})();
