// 题库管理页：解析 Excel/CSV、批量导入、题目列表、考试发布与管理
(function () {
  const $ = (id) => document.getElementById(id);
  const state = {
    parsedItems: [],
    selectedQuestionIds: new Set(),
    selectedUserIds: new Set(),
  };

  const TYPE_LABEL = { single: '单选', multiple: '多选', judge: '判断' };

  // ---------- 工具 ----------
  const el = (tag, attrs, children) => {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach((key) => {
        const value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else node.setAttribute(key, value === true ? '' : String(value));
      });
    }
    (children || []).forEach((child) => {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  };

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

  function showMsg(node, text, ok) {
    node.textContent = text || '';
    node.className = 'msg ' + (ok ? 'ok' : 'error');
  }

  function formatTime(ms) {
    if (!ms) return '-';
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // 解析分隔文本：自动识别 Tab（Excel 复制）或逗号（CSV），支持引号包裹
  function parseDelimited(text, delimiter) {
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
        continue;
      }
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\r') {
        /* 忽略 */
      } else {
        field += ch;
      }
    }
    if (field !== '' || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter((r) => r.some((v) => String(v).trim() !== ''));
  }

  function detectDelimiter(text) {
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const tabs = (firstLine.match(/\t/g) || []).length;
    const commas = (firstLine.match(/,/g) || []).length;
    return tabs >= commas ? '\t' : ',';
  }

  const HEADER_ALIASES = {
    type: ['类型', '题型', '题目类型'],
    stem: ['题干', '题目', '问题', '题目内容'],
    answer: ['答案', '正确答案', '标准答案'],
    explanation: ['解析', '答案解析', '说明', '备注'],
    category: ['分类', '类别', '知识点', '课程', '章节'],
    difficulty: ['难度', '难度等级'],
  };

  function findColumn(headers, aliases) {
    for (let i = 0; i < headers.length; i++) {
      const h = String(headers[i] || '').replace(/\s/g, '');
      if (aliases.some((alias) => h === alias)) return i;
    }
    for (let i = 0; i < headers.length; i++) {
      const h = String(headers[i] || '').replace(/\s/g, '');
      if (aliases.some((alias) => h.includes(alias))) return i;
    }
    return -1;
  }

  function normalizeType(raw, options, answer) {
    const v = String(raw || '').trim();
    if (/多选|multiple|multi/i.test(v)) return 'multiple';
    if (/判断|judge|true.?false|是非/i.test(v)) return 'judge';
    if (/单选|single|choice/i.test(v)) return 'single';
    if (!v) {
      if (options.length === 0) return 'judge';
      if (String(answer).replace(/[^A-Za-z]/g, '').length > 1) return 'multiple';
      return 'single';
    }
    return 'single';
  }

  function normalizeAnswer(raw, type) {
    const v = String(raw || '').trim().toUpperCase();
    if (type === 'judge') {
      if (['T', 'TRUE', '对', '正确', '是', '√', '✓', 'Y', '1'].includes(v)) return 'T';
      if (['F', 'FALSE', '错', '错误', '否', '×', 'X', 'N', '0'].includes(v)) return 'F';
      return '';
    }
    return v
      .replace(/[^A-Z]/g, '')
      .split('')
      .sort()
      .join('');
  }

  function buildItem(row, index) {
    const type = normalizeType(row.type, row.options, row.answer);
    const answer = normalizeAnswer(row.answer, type);
    const stem = String(row.stem || '').trim();

    if (!stem) return { error: `第 ${index} 行：题干为空` };
    if (!answer) return { error: `第 ${index} 行：答案无法识别（想表达正确答案是哪个）` };
    if (type !== 'judge') {
      if (row.options.length < 2) return { error: `第 ${index} 行：选项少于 2 个` };
      const keys = row.options.map((_, i) => String.fromCharCode(65 + i)).join('');
      for (const ch of answer) {
        if (!keys.includes(ch)) return { error: `第 ${index} 行：答案 ${ch} 超出选项范围` };
      }
      if (type === 'single' && answer.length !== 1) {
        return { error: `第 ${index} 行：单选题只能有一个答案` };
      }
    }
    return {
      value: {
        type,
        stem,
        options: row.options,
        answer,
        explanation: String(row.explanation || '').trim(),
        category: String(row.category || '').trim(),
        difficulty: String(row.difficulty || '').trim() || 1,
      },
    };
  }

  function parseText(rawText) {
    // 去掉 Excel 另存 CSV 时可能带的 BOM，避免表头变成「﻿类型」
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    const delimiter = detectDelimiter(text);
    const rows = parseDelimited(text, delimiter);
    if (rows.length === 0) return { items: [], errors: [{ row: 0, error: '没有读到任何内容' }] };

    const headers = rows[0].map((h) => String(h).trim());
    const hasHeader = findColumn(headers, HEADER_ALIASES.stem) !== -1;

    const col = {
      type: hasHeader ? findColumn(headers, HEADER_ALIASES.type) : 0,
      stem: hasHeader ? findColumn(headers, HEADER_ALIASES.stem) : 1,
      answer: hasHeader ? findColumn(headers, HEADER_ALIASES.answer) : -1,
      explanation: hasHeader ? findColumn(headers, HEADER_ALIASES.explanation) : -1,
      category: hasHeader ? findColumn(headers, HEADER_ALIASES.category) : -1,
      difficulty: hasHeader ? findColumn(headers, HEADER_ALIASES.difficulty) : -1,
    };

    // 选项列：表头以「选项」开头，或列名正好是 A-F
    const optionCols = [];
    if (hasHeader) {
      headers.forEach((h, i) => {
        const clean = h.replace(/\s/g, '');
        if (clean.startsWith('选项') || /^[A-Ha-h]$/.test(clean)) optionCols.push(i);
      });
    } else {
      for (let i = 2; i < 8; i++) optionCols.push(i);
      col.answer = 8;
      col.explanation = 9;
      col.category = 10;
      col.difficulty = 11;
    }

    const dataRows = hasHeader ? rows.slice(1) : rows;
    const items = [];
    const errors = [];

    dataRows.forEach((row, idx) => {
      const rowNumber = idx + (hasHeader ? 2 : 1);
      const options = optionCols
        .map((i) => String(row[i] || '').trim())
        .filter((text) => text !== '');

      const built = buildItem(
        {
          type: col.type >= 0 ? row[col.type] : '',
          stem: col.stem >= 0 ? row[col.stem] : '',
          options,
          answer: col.answer >= 0 ? row[col.answer] : '',
          explanation: col.explanation >= 0 ? row[col.explanation] : '',
          category: col.category >= 0 ? row[col.category] : '',
          difficulty: col.difficulty >= 0 ? row[col.difficulty] : '',
        },
        rowNumber
      );

      if (built.error) errors.push({ row: rowNumber, error: built.error });
      else items.push(built.value);
    });

    return { items, errors };
  }

  // ---------- 导入流程 ----------
  function checkData() {
    const text = $('import-text').value;
    const msg = $('import-msg');
    const preview = $('import-preview');
    preview.textContent = '';
    state.parsedItems = [];

    if (!text.trim()) {
      showMsg(msg, '请先粘贴内容，或选择一个 CSV 文件', false);
      $('import-btn').disabled = true;
      return;
    }

    const { items, errors } = parseText(text);
    state.parsedItems = items;

    const lines = [];
    lines.push(`识别到 ${items.length} 道可导入的题目，${errors.length} 行有问题。`);
    items.slice(0, 5).forEach((item, i) => {
      lines.push(
        `${i + 1}. [${TYPE_LABEL[item.type]}] ${item.stem.slice(0, 40)}${item.stem.length > 40 ? '…' : ''}` +
          ` → 答案 ${item.answer}${item.category ? ' · ' + item.category : ''}`
      );
    });
    if (items.length > 5) lines.push(`… 其余 ${items.length - 5} 道略`);
    errors.slice(0, 10).forEach((e) => lines.push('✗ 第 ' + e.row + ' 行：' + e.error.replace(/^第 \d+ 行：/, '')));
    if (errors.length > 10) lines.push(`… 还有 ${errors.length - 10} 条错误未显示`);

    preview.textContent = lines.join('\n');
    $('import-btn').disabled = items.length === 0;

    if (errors.length > 0 && items.length === 0) showMsg(msg, '所有行都有问题，请先修正格式', false);
    else if (errors.length > 0) showMsg(msg, `有 ${errors.length} 行会被跳过，其余可以导入`, false);
    else showMsg(msg, '数据检查通过，可以导入', true);
  }

  async function doImport() {
    const msg = $('import-msg');
    const items = state.parsedItems;
    if (items.length === 0) return;

    // 整批一次发过去：同一次导入的题目 created_at 必须相同，才能被当成「同一个导入批次」
    if (items.length > 500) {
      showMsg(msg, `一次最多导入 500 道题，现在有 ${items.length} 道，请分两次导入`, false);
      return;
    }

    $('import-btn').disabled = true;
    showMsg(msg, '正在导入…', true);

    let inserted = 0;
    const allErrors = [];

    try {
      const result = await api('/api/admin/questions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      inserted = result.inserted || 0;
      (result.errors || []).forEach((e) => allErrors.push(e));

      showMsg(msg, `导入完成：成功 ${inserted} 道${allErrors.length ? '，失败 ' + allErrors.length + ' 道' : ''}`, true);
      $('import-text').value = '';
      $('import-preview').textContent = '';
      state.parsedItems = [];
      loadList();
      loadBatches();
    } catch (err) {
      showMsg(msg, err.message || '导入失败', false);
    } finally {
      $('import-btn').disabled = true;
    }
  }

  // ---------- 题库列表 ----------
  async function loadList(keyword) {
    const msg = $('list-msg');
    msg.textContent = '';
    const body = $('list-body');
    body.innerHTML = '';

    try {
      const q = keyword ? '?q=' + encodeURIComponent(keyword) : '';
      const data = await api('/api/admin/questions' + q);
      $('list-count').textContent = `共 ${data.total} 道题${keyword ? '（搜索结果）' : ''}`;

      (data.items || []).forEach((item) => {
        const delBtn = el('button', { type: 'button', class: 'btn small danger', text: '下架' });
        delBtn.addEventListener('click', async () => {
          if (!window.confirm('确定下架这道题？下架后不再抽到，但历史成绩不受影响。')) return;
          try {
            await api('/api/admin/questions?id=' + item.id, { method: 'DELETE' });
            delBtn.closest('tr').remove();
          } catch (err) {
            showMsg(msg, err.message || '下架失败', false);
          }
        });

        body.appendChild(
          el('tr', {}, [
            el('td', { class: 'num', text: String(item.id) }),
            el('td', {}, [
              el('div', { text: item.stem.length > 50 ? item.stem.slice(0, 50) + '…' : item.stem }),
              el('div', { class: 'muted', style: 'font-size:.78rem', text: `${TYPE_LABEL[item.type] || item.type} · 答案 ${item.answer}` }),
            ]),
            el('td', { class: 'num', text: item.answer }),
            el('td', { text: item.category || '' }),
            el('td', {}, [el('span', { class: 'badge ' + (item.active ? 'ok' : ''), text: item.active ? '启用' : '已下架' })]),
            el('td', {}, item.active ? [delBtn] : []),
          ])
        );
      });

      if ((data.items || []).length === 0) {
        body.appendChild(el('tr', {}, [el('td', { colspan: '6', class: 'empty', text: '没有匹配的题目' })]));
      }
    } catch (err) {
      showMsg(msg, err.message || '加载失败', false);
    }
  }

  // ---------- 考试：发布表单 ----------
  function localDatetimeValue(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function updatePickSelectedCount() {
    $('pick-selected-count').textContent = `已选 ${state.selectedQuestionIds.size} 道题 · 已下架的题目不会出现在勾选列表里`;
  }

  function updateAssigneeCount() {
    $('assignee-count').textContent = `已选 ${state.selectedUserIds.size} 人`;
  }

  async function loadCategoriesInto(select) {
    try {
      const data = await api('/api/categories');
      (data.items || []).forEach((item) => {
        select.appendChild(el('option', { value: item.name, text: `${item.name}（${item.count} 题）` }));
      });
    } catch {
      /* 分类加载失败不影响手动选题 */
    }
  }

  async function loadAssignees() {
    const box = $('assignee-list');
    box.innerHTML = '';
    try {
      const data = await api('/api/admin/users');
      const items = (data.items || []).filter((u) => u.active);
      if (items.length === 0) {
        box.appendChild(el('div', { class: 'muted', text: '还没有可选的员工' }));
        return;
      }
      items.forEach((u) => {
        const input = el('input', { type: 'checkbox', value: String(u.id) });
        if (state.selectedUserIds.has(u.id)) input.checked = true;
        input.addEventListener('change', () => {
          if (input.checked) state.selectedUserIds.add(u.id);
          else state.selectedUserIds.delete(u.id);
          updateAssigneeCount();
        });
        box.appendChild(
          el('label', {}, [input, el('span', { text: `${u.display_name || u.username}（${u.username}）` })])
        );
      });
      updateAssigneeCount();
    } catch (err) {
      box.appendChild(el('div', { class: 'muted', text: err.message || '员工列表加载失败' }));
    }
  }

  async function loadPicker(keyword) {
    const box = $('pick-list');
    box.innerHTML = '';
    try {
      const q = keyword ? '&q=' + encodeURIComponent(keyword) : '';
      const data = await api('/api/admin/questions?limit=100' + q);
      const all = data.items || [];
      // 已下架的题目不能用于组卷，勾选列表里直接不显示
      const items = all.filter((item) => item.active);
      const hidden = all.length - items.length;

      if (items.length === 0) {
        box.appendChild(
          el('div', {
            class: 'muted',
            text: hidden > 0 ? `匹配到的 ${hidden} 道题都已下架，不能用来组卷` : '没有匹配的题目',
          })
        );
        return;
      }

      items.forEach((item) => {
        const input = el('input', { type: 'checkbox', value: String(item.id) });
        if (state.selectedQuestionIds.has(item.id)) input.checked = true;
        input.addEventListener('change', () => {
          if (input.checked) state.selectedQuestionIds.add(item.id);
          else state.selectedQuestionIds.delete(item.id);
          updatePickSelectedCount();
        });
        box.appendChild(
          el('label', {}, [
            input,
            el('span', { text: `[${TYPE_LABEL[item.type] || item.type}] ${item.stem.slice(0, 46)}${item.stem.length > 46 ? '…' : ''}` }),
          ])
        );
      });

      const notes = [`只显示前 ${items.length} 条，用搜索定位其它题目`];
      if (hidden > 0) notes.unshift(`已跳过 ${hidden} 道已下架题目`);
      box.appendChild(
        el('div', { class: 'muted', style: 'font-size:.78rem;padding-top:6px', text: notes.join('；') })
      );
    } catch (err) {
      box.appendChild(el('div', { class: 'muted', text: err.message || '题目加载失败' }));
    }
  }

  // 导入批次下拉框（选题方式选「用某一次导入的题目」时用）
  async function loadBatches() {
    const select = $('pick-batch');
    const previous = select.value;
    select.innerHTML = '';
    try {
      const data = await api('/api/admin/batches');
      const items = data.items || [];
      if (items.length === 0) {
        select.appendChild(el('option', { value: '', text: '题库还是空的，请先导入题目' }));
        return;
      }
      items.forEach((item) => {
        const usable = item.active_count > 0;
        const label =
          `${formatTime(item.batch)} 导入（共 ${item.total} 题` +
          (item.active_count === item.total ? '' : `，可用 ${item.active_count} 题`) +
          '）' +
          (item.latest ? ' ← 最近一次' : '') +
          (usable ? '' : ' ✗ 已全部下架，不可用');
        const option = el('option', { value: String(item.batch), text: label });
        if (!usable) option.disabled = true;
        select.appendChild(option);
      });

      // 默认选最近一次「还能用」的批次；用户上次选的批次如果还能用，就保留他的选择
      const keep = previous && items.some((item) => String(item.batch) === previous && item.active_count > 0);
      if (keep) {
        select.value = previous;
      } else {
        const firstUsable = items.find((item) => item.active_count > 0);
        if (firstUsable) select.value = String(firstUsable.batch);
      }
    } catch (err) {
      select.appendChild(el('option', { value: '', text: err.message || '批次加载失败' }));
    }
  }

  async function publishExam() {
    const msg = $('exam-msg');
    const title = $('exam-title').value.trim();
    const deadlineRaw = $('exam-deadline').value;

    if (!title) return showMsg(msg, '请填写考试名称', false);
    if (!deadlineRaw) return showMsg(msg, '请选择截止时间', false);

    const deadline = new Date(deadlineRaw).getTime();
    if (!Number.isFinite(deadline)) return showMsg(msg, '截止时间格式不正确', false);
    if (deadline <= Date.now()) return showMsg(msg, '截止时间必须晚于现在', false);

    const audience = $('exam-audience').value;
    const assigneeIds = Array.from(state.selectedUserIds);
    if (audience === 'pick' && assigneeIds.length === 0) {
      return showMsg(msg, '选择「指定人员」时至少要勾选一个员工', false);
    }

    const body = {
      title,
      description: $('exam-desc').value.trim(),
      pass_score: Number($('exam-pass').value) || 60,
      deadline,
      audience,
      assignee_ids: audience === 'pick' ? assigneeIds : [],
    };

    if ($('pick-mode').value === 'manual') {
      if (state.selectedQuestionIds.size === 0) return showMsg(msg, '请至少勾选一道题目', false);
      body.question_ids = Array.from(state.selectedQuestionIds);
    } else if ($('pick-mode').value === 'batch') {
      const batch = Number($('pick-batch').value);
      if (!batch) return showMsg(msg, '还没有可用的导入批次，请先导入题库，或改用其它选题方式', false);
      body.pick = { batch };
    } else {
      body.pick = {
        category: $('pick-category').value,
        count: Number($('pick-count').value) || 10,
      };
    }

    $('exam-publish').disabled = true;
    showMsg(msg, '正在发布…', true);

    try {
      const result = await api('/api/admin/exams', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      showMsg(msg, `发布成功：共 ${result.question_count} 道题。员工在「我的 → 待办考试」里就能看到了。`, true);
      $('exam-title').value = '';
      $('exam-desc').value = '';
      state.selectedQuestionIds.clear();
      state.selectedUserIds.clear();
      updatePickSelectedCount();
      updateAssigneeCount();
      loadExams();
    } catch (err) {
      showMsg(msg, err.message || '发布失败', false);
    } finally {
      $('exam-publish').disabled = false;
    }
  }

  // ---------- 考试：列表与名单 ----------
  async function loadExams() {
    const body = $('exam-body');
    body.innerHTML = '';
    $('exam-empty').hidden = true;
    $('exam-list-msg').textContent = '';

    try {
      const data = await api('/api/admin/exams');
      const items = data.items || [];
      if (items.length === 0) {
        $('exam-empty').hidden = false;
        return;
      }

      items.forEach((exam) => {
        const detailBtn = el('button', { type: 'button', class: 'btn small', text: '查看名单' });
        detailBtn.addEventListener('click', () => showDetail(exam.id, exam.title));

        const cancelBtn = el('button', { type: 'button', class: 'btn small danger', text: '取消' });
        cancelBtn.addEventListener('click', async () => {
          if (!window.confirm(`取消「${exam.title}」？员工将不再看到这场考试，已交卷的成绩保留。`)) return;
          try {
            await api('/api/admin/exams?id=' + exam.id, { method: 'DELETE' });
            loadExams();
          } catch (err) {
            showMsg($('exam-list-msg'), err.message || '取消失败', false);
          }
        });

        body.appendChild(
          el('tr', {}, [
            el('td', {}, [
              el('div', { text: exam.title }),
              exam.description ? el('div', { class: 'muted', style: 'font-size:.78rem', text: exam.description }) : null,
            ]),
            el('td', { class: 'num', text: String(exam.question_count) }),
            el('td', { class: 'num', text: `${exam.pass_score} 分` }),
            el('td', { class: 'num', text: formatTime(exam.deadline) }),
            el('td', { class: 'num', text: `${exam.done_count} / ${exam.assignee_count}` }),
            el('td', {}, [
              exam.expired
                ? el('span', { class: 'badge', text: '已截止' })
                : el('span', { class: 'badge ok', text: '进行中' }),
            ]),
            el('td', { class: 'ops-cell' }, [el('div', { class: 'user-ops' }, [detailBtn, cancelBtn])]),
          ])
        );
      });
    } catch (err) {
      showMsg($('exam-list-msg'), err.message || '加载失败', false);
    }
  }

  async function showDetail(id, title) {
    const box = $('exam-detail');
    const body = $('detail-body');
    box.hidden = false;
    $('detail-title').textContent = `参考名单 · ${title}`;
    body.innerHTML = '';
    body.appendChild(el('tr', {}, [el('td', { colspan: '5', class: 'empty', text: '加载中…' })]));

    try {
      const data = await api('/api/admin/exams?id=' + id);
      body.innerHTML = '';
      const list = data.participants || [];
      if (list.length === 0) {
        body.appendChild(el('tr', {}, [el('td', { colspan: '5', class: 'empty', text: '这场考试还没有指定参与人' })]));
        return;
      }
      const STATUS = {
        pending: ['待考', ''],
        passed: ['已通过', 'ok'],
        failed: ['未通过', 'err'],
        missing: ['未参考', 'err'],
      };
      list.forEach((p) => {
        const meta = STATUS[p.status] || [p.status, ''];
        body.appendChild(
          el('tr', {}, [
            el('td', { text: p.username }),
            el('td', { text: p.display_name || '' }),
            el('td', {}, [el('span', { class: 'badge ' + meta[1], text: meta[0] })]),
            el('td', { class: 'num', text: p.score === null ? '-' : p.score + ' 分' }),
            el('td', { class: 'num', text: p.submitted_at ? formatTime(p.submitted_at) : '-' }),
          ])
        );
      });
      box.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      body.innerHTML = '';
      body.appendChild(el('tr', {}, [el('td', { colspan: '5', class: 'empty', text: err.message || '加载失败' })]));
    }
  }

  // ---------- 文件读取 ----------
  function readFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const buffer = reader.result;
      let text = '';
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      } catch {
        try {
          text = new TextDecoder('gbk').decode(buffer);
        } catch {
          text = new TextDecoder('utf-8').decode(buffer);
        }
      }
      $('import-text').value = text;
      checkData();
    };
    reader.readAsArrayBuffer(file);
  }

  // ---------- 视图切换与初始化 ----------
  function switchView(name) {
    document.querySelectorAll('.nav button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === name);
    });
    ['import', 'list', 'exams'].forEach((key) => {
      $('view-' + key).hidden = key !== name;
    });
    if (name === 'list') loadList($('search-input').value.trim());
    if (name === 'exams') {
      loadExams();
      loadBatches();
    }
  }

  async function init() {
    try {
      const me = await api('/api/me');
      if (!me.user) {
        window.location.replace('/index.html');
        return;
      }
      if (me.user.role !== 'admin') {
        alert('这个页面只有管理员可以访问');
        window.location.replace('/app.html');
        return;
      }
      $('who').textContent = me.user.display_name || me.user.username;
    } catch {
      return;
    }

    document.querySelectorAll('.nav button').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // 导入
    $('check-btn').addEventListener('click', checkData);
    $('import-btn').addEventListener('click', doImport);
    $('file-btn').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) readFile(file);
      event.target.value = '';
    });

    // 题库列表
    $('search-btn').addEventListener('click', () => loadList($('search-input').value.trim()));
    $('search-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') loadList($('search-input').value.trim());
    });

    // 考试发布表单
    $('exam-deadline').value = localDatetimeValue(Date.now() + 7 * 86400000);
    await loadCategoriesInto($('pick-category'));
    await loadBatches();

    $('exam-audience').addEventListener('change', () => {
      const pick = $('exam-audience').value === 'pick';
      $('assignee-box').hidden = !pick;
      if (pick) loadAssignees();
    });

    $('pick-mode').addEventListener('change', () => {
      const mode = $('pick-mode').value;
      $('manual-box').hidden = mode !== 'manual';
      $('random-box').hidden = mode !== 'random';
      $('batch-box').hidden = mode !== 'batch';
      if (mode === 'manual') loadPicker($('pick-search').value.trim());
      if (mode === 'batch') loadBatches();
    });

    $('pick-search-btn').addEventListener('click', () => loadPicker($('pick-search').value.trim()));
    $('pick-search').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') loadPicker($('pick-search').value.trim());
    });
    $('pick-clear').addEventListener('click', () => {
      state.selectedQuestionIds.clear();
      updatePickSelectedCount();
      document.querySelectorAll('#pick-list input[type="checkbox"]').forEach((box) => {
        box.checked = false;
      });
    });

    $('exam-publish').addEventListener('click', publishExam);
    $('exam-reload').addEventListener('click', loadExams);
    $('detail-close').addEventListener('click', () => {
      $('exam-detail').hidden = true;
    });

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
