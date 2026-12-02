// 答题页：自由练习 / 正式考试 / 错题重练
//   普通打开        → 自由练习（随机抽题）
//   ?exam=12        → 进入考试，题目由管理员发布时固定
//   ?from=wrong     → 错题重练，只抽自己答错过的题
(function () {
  const $ = (id) => document.getElementById(id);

  const params = new URLSearchParams(window.location.search);
  const examId = Number(params.get('exam')) || 0;
  const fromWrong = params.get('from') === 'wrong';

  const state = {
    user: null,
    run: null, // { run_id, questions: [...], exam?: {...} }
    busy: false,
    mode: examId > 0 ? 'exam' : fromWrong ? 'wrong' : 'practice',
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

  // 截止时间的人话版本：「今天截止 / 明天截止 / 3 天后截止」
  function dueText(ms) {
    const diff = ms - Date.now();
    if (diff <= 0) return '已截止';
    const days = Math.ceil(diff / 86400000);
    if (days <= 1) {
      const hours = Math.ceil(diff / 3600000);
      return hours <= 1 ? '不到 1 小时截止' : `约 ${hours} 小时后截止`;
    }
    if (days === 2) return '明天截止';
    return `${days - 1} 天后截止`;
  }

  // 「开始一次自由练习」和「待办考试」两块一起显示 / 一起隐藏
  function setHome(visible) {
    $('practice-home').hidden = !visible;
  }

  // ---------- 待办考试 ----------
  async function loadTodoExams() {
    const list = $('todo-exam-list');
    const empty = $('todo-empty');
    const card = $('todo-card');
    list.innerHTML = '';
    empty.hidden = true;
    card.hidden = false;

    try {
      const data = await api('/api/exams');
      // 只显示还没考的；已通过和已逾期不在这里出现
      const pending = (data.items || []).filter((item) => item.status === 'todo' || item.status === 'started');

      if (pending.length === 0) {
        empty.hidden = false;
        return;
      }

      pending.forEach((exam) => {
        const btn = el('button', {
          type: 'button',
          class: 'btn small primary',
          text: exam.status === 'started' ? '继续作答' : '开始考试',
        });
        btn.addEventListener('click', () => {
          window.location.href = '/app.html?exam=' + exam.id;
        });

        list.appendChild(
          el('div', { class: 'exam-item' }, [
            el('div', { class: 'row' }, [
              el('div', { class: 'exam-title grow', text: exam.title }),
              el('span', { class: 'badge ok', text: exam.status === 'started' ? '进行中' : '待考' }),
            ]),
            el('div', { class: 'exam-meta' }, [
              el('span', { text: `${exam.question_count} 题` }),
              el('span', { text: `及格 ${exam.pass_score} 分` }),
              el('span', { text: `截止 ${formatTime(exam.deadline)}` }),
              el('span', { text: dueText(exam.deadline) }),
            ]),
            el('div', { class: 'row' }, [btn]),
          ])
        );
      });
    } catch (err) {
      empty.hidden = false;
      empty.textContent = err.message || '待办考试加载失败';
    }
  }

  // ---------- 抽题 ----------
  function showFatal(text) {
    const msg = $('quiz-msg');
    setHome(true);
    showMsg(msg, text, false);
    const btn = el('button', {
      type: 'button',
      class: 'btn block',
      text: '返回我的主页',
      style: 'margin-top:10px',
      onclick: () => {
        window.location.href = '/profile.html';
      },
    });
    $('setup-card').appendChild(btn);
  }

  async function startExam() {
    const head = $('exam-head');
    head.classList.remove('hidden');
    setHome(false);
    showMsg($('quiz-msg'), '', true);

    try {
      const data = await api('/api/exams', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ exam_id: examId }),
      });
      state.run = data;
      $('exam-title').textContent = data.exam.title;
      $('exam-deadline').textContent = `截止 ${formatTime(data.exam.deadline)}`;
      $('exam-desc').textContent = data.exam.description || '';
      renderQuiz();
    } catch (err) {
      head.classList.add('hidden');
      showFatal(err.message || '进入考试失败');
    }
  }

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
      if (fromWrong) query.set('from', 'wrong');
      else if (category) query.set('category', category);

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
    setHome(false);
    $('result-area').hidden = true;
    $('submit-msg').textContent = '';
    $('quiz-progress').textContent = state.run.resumed
      ? `共 ${state.run.questions.length} 题 · 接着上次继续做`
      : `共 ${state.run.questions.length} 题`;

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
    setHome(false);
    $('exam-head').classList.add('hidden');
    area.hidden = false;

    const isExam = !!result.exam;
    const passText = isExam
      ? result.exam.passed
        ? '考试通过'
        : '未通过'
      : result.score >= 60
        ? '及格'
        : '未及格';
    const passClass = (isExam ? result.exam.passed : result.score >= 60) ? 'ok' : 'err';

    const badges = [
      el('span', { class: 'badge ' + passClass, text: passText }),
      el('span', { class: 'badge', text: `答对 ${result.correct} / ${result.total}` }),
    ];
    if (isExam) {
      badges.push(el('span', { class: 'badge', text: `及格线 ${result.exam.pass_score} 分` }));
      if (result.exam.on_time === false) badges.push(el('span', { class: 'badge err', text: '逾期提交' }));
    }

    const actions = [];
    if (isExam) {
      actions.push(
        el('button', {
          type: 'button',
          class: 'btn small',
          text: '返回答题页',
          onclick: () => {
            window.location.href = '/app.html';
          },
        })
      );
      actions.push(
        el('button', {
          type: 'button',
          class: 'btn small primary',
          text: '回我的主页',
          onclick: () => {
            window.location.href = '/profile.html#exams';
          },
        })
      );
    } else {
      actions.push(
        el('button', {
          type: 'button',
          class: 'btn small',
          text: '再来一次',
          onclick: () => {
            area.hidden = true;
            setHome(true);
            loadTodoExams();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          },
        })
      );
      actions.push(
        el('button', {
          type: 'button',
          class: 'btn small',
          text: '去错题本',
          onclick: () => {
            window.location.href = '/profile.html#wrong';
          },
        })
      );
    }

    area.appendChild(
      el('div', { class: 'card' }, [
        isExam ? el('div', { class: 'q-meta', text: result.exam.title }) : null,
        el('div', { class: 'result-head' }, [
          el('div', { class: 'score-big', text: String(result.score) }),
          el('div', {}, [
            el('div', { text: '分', class: 'muted' }),
            el('div', { class: 'row', style: 'margin-top:6px' }, badges),
          ]),
          el('div', { class: 'grow' }),
          el('div', { class: 'row' }, actions),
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

    $('start-btn').addEventListener('click', startQuiz);
    $('submit-btn').addEventListener('click', submitQuiz);
    $('quit-btn').addEventListener('click', () => {
      if (state.mode === 'exam') {
        if (!window.confirm('现在离开，本次作答不会保存，但考试机会还在，可以再点「继续作答」。确定离开吗？')) return;
        window.location.href = '/profile.html#exams';
        return;
      }
      if (!window.confirm('放弃本次答题？已作答的内容不会保存。')) return;
      state.run = null;
      $('quiz-area').hidden = true;
      setHome(true);
      $('question-list').innerHTML = '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    $('logout-btn').addEventListener('click', async () => {
      try {
        await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      } catch {
        /* 忽略 */
      }
      window.location.replace('/index.html');
    });

    if (state.mode === 'exam') {
      startExam();
      return;
    }

    // 分类下拉框（考试模式下用不到）
    try {
      const data = await api('/api/categories');
      const select = $('category-select');
      (data.items || []).forEach((item) => {
        select.appendChild(el('option', { value: item.name, text: `${item.name}（${item.count} 题）` }));
      });
    } catch {
      /* 分类加载失败不影响答题 */
    }

    if (state.mode === 'wrong') {
      $('setup-card').querySelector('h2').textContent = '错题重练';
      $('setup-card').querySelector('p.muted').textContent = '只抽你在错题本里出现过的题目，答对后仍会保留在错题本里，可以反复练到会为止。';
      $('start-btn').textContent = '开始重练错题';
      $('count-select').value = '10';
      startQuiz();
      return;
    }

    // 普通模式：加载下方的待办考试
    loadTodoExams();
  }

  init();
})();
