// 登录 / 注册页面的交互
(function () {
  const form = document.getElementById('auth-form');
  const msg = document.getElementById('msg');
  const submitBtn = document.getElementById('submit-btn');
  const nameField = document.getElementById('name-field');
  const codeField = document.getElementById('code-field');
  const tabs = document.querySelectorAll('.tab');

  let mode = 'login';

  function setMode(next) {
    mode = next;
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.mode === mode));
    nameField.hidden = mode !== 'register';
    codeField.hidden = mode !== 'register';
    submitBtn.textContent = mode === 'login' ? '登录' : '注册';
    msg.textContent = '';
    msg.className = 'msg';
  }

  tabs.forEach((t) => t.addEventListener('click', () => setMode(t.dataset.mode)));

  function showMsg(text, ok) {
    msg.textContent = text;
    msg.className = 'msg ' + (ok ? 'ok' : 'error');
  }

  async function postJson(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok) throw new Error(data.error || '请求失败（' + res.status + '）');
    return data;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fd = new FormData(form);
    const payload = {
      username: String(fd.get('username') || '').trim(),
      password: String(fd.get('password') || ''),
    };

    if (!payload.username || !payload.password) {
      showMsg('请填写登录名和密码', false);
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = mode === 'login' ? '登录中…' : '注册中…';

    try {
      if (mode === 'login') {
        await postJson('/api/login', payload);
      } else {
        payload.display_name = String(fd.get('display_name') || '').trim();
        payload.admin_code = String(fd.get('admin_code') || '').trim();
        await postJson('/api/register', payload);
      }
      showMsg('成功，正在进入…', true);
      window.location.href = '/app.html';
    } catch (err) {
      showMsg(err.message || '出错了，请稍后再试', false);
      submitBtn.disabled = false;
      submitBtn.textContent = mode === 'login' ? '登录' : '注册';
    }
  });

  // 已经登录过，直接进答题页
  fetch('/api/me', { credentials: 'same-origin' })
    .then((r) => r.json())
    .then((data) => {
      if (data && data.user) window.location.replace('/app.html');
    })
    .catch(() => {});
})();
