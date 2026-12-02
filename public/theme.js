// 深色模式：在 <head> 里同步加载，先上色再渲染，避免切页闪白
(function () {
  const KEY = 'quiz-theme';
  const root = document.documentElement;
  let started = false;

  function paint(theme) {
    root.setAttribute('data-theme', theme);
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      const dark = theme === 'dark';
      btn.textContent = dark ? '☀️' : '🌙';
      btn.title = dark ? '切换到浅色模式' : '切换到深色模式';
      btn.setAttribute('aria-label', btn.title);
    });
  }

  function readSaved() {
    try {
      return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }

  function toggle() {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* 隐私模式存不了就算了，本次仍然生效 */
    }
    paint(next);
  }

  function init() {
    if (started) return;
    started = true;
    paint(root.getAttribute('data-theme') || readSaved());
    document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.addEventListener('click', toggle);
    });
  }

  paint(readSaved());

  window.QuizTheme = { toggle, init };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
