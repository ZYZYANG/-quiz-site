// 题库管理页：解析 Excel/CSV、批量导入、题目列表、员工列表
(function () {
  const $ = (id) => document.getElementById(id);
  const state = { parsedItems: [] };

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

    $('import-btn').disabled = true;
    showMsg(msg, '正在导入…', true);

    let inserted = 0;
    const allErrors = [];

    try {
      for (let i = 0; i < items.length; i += 200) {
        const chunk = items.slice(i, i + 200);
        const result = await api('/api/admin/questions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ items: chunk }),
        });
        inserted += result.inserted || 0;
        (result.errors || []).forEach((e) => allErrors.push(e));
      }
      showMsg(msg, `导入完成：成功 ${inserted} 道${allErrors.length ? '，失败 ' + allErrors.length + ' 道' : ''}`, true);
      $('import-text').value = '';
      $('import-preview').textContent = '';
      state.parsedItems = [];
      loadList();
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

  // ---------- 员工列表 ----------
  async function loadUsers() {
    const body = $('users-body');
    body.innerHTML = '';
    $('users-empty').hidden = true;
    try {
      const data = await api('/api/admin/users');
      const items = data.items || [];
      if (items.length === 0) {
        $('users-empty').hidden = false;
        return;
      }
      items.forEach((u) => {
        body.appendChild(
          el('tr', {}, [
            el('td', { text: u.username }),
            el('td', { text: u.display_name || '' }),
            el('td', { text: u.role === 'admin' ? '管理员' : '员工' }),
            el('td', { class: 'num', text: String(u.exam_count || 0) }),
            el('td', { class: 'num', text: u.last_exam_at ? new Date(u.last_exam_at).toLocaleString() : '-' }),
          ])
        );
      });
    } catch (err) {
      $('users-empty').hidden = false;
      $('users-empty').textContent = err.message || '加载失败';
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
    ['import', 'list', 'users'].forEach((key) => {
      $('view-' + key).hidden = key !== name;
    });
    if (name === 'list') loadList($('search-input').value.trim());
    if (name === 'users') loadUsers();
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

    $('check-btn').addEventListener('click', checkData);
    $('import-btn').addEventListener('click', doImport);
    $('file-btn').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) readFile(file);
      event.target.value = '';
    });
    $('search-btn').addEventListener('click', () => loadList($('search-input').value.trim()));
    $('search-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') loadList($('search-input').value.trim());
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
