-- ============================================================
-- 内部培训答题网站 · 数据库建表脚本（Cloudflare D1 / SQLite 语法）
-- 使用方法：在 Cloudflare D1 控制台的 SQL 编辑器里，整段粘贴后点「Execute」
-- 可重复执行：全部使用 IF NOT EXISTS，不会删除已有数据
-- ============================================================

-- 1. 员工账号表
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE,          -- 登录名，3-20 位字母/数字/下划线
  display_name  TEXT    NOT NULL DEFAULT '',      -- 显示姓名
  password_hash TEXT    NOT NULL,                 -- PBKDF2-SHA256 哈希后的密码
  salt          TEXT    NOT NULL,                 -- 每个用户独立的随机盐（十六进制）
  role          TEXT    NOT NULL DEFAULT 'user',  -- user 普通员工 / admin 管理员
  active        INTEGER NOT NULL DEFAULT 1,       -- 1 启用 / 0 停用（离职账号用这个关掉）
  created_at    INTEGER NOT NULL                  -- 注册时间（毫秒时间戳）
);

-- 2. 登录会话表（登录成功后写入，用来识别"谁在答题"）
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT    PRIMARY KEY,                 -- 随机 64 位十六进制串
  user_id    INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,                    -- 过期时间（毫秒时间戳）
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- 3. 题库表
CREATE TABLE IF NOT EXISTS questions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT    NOT NULL DEFAULT 'single',  -- single 单选 / multiple 多选 / judge 判断
  stem        TEXT    NOT NULL,                   -- 题干
  options     TEXT    NOT NULL DEFAULT '[]',      -- JSON 数组，例如 [{"key":"A","text":"选项一"}]
  answer      TEXT    NOT NULL,                   -- 正确答案：'A' / 'AB' / 'T' / 'F'
  explanation TEXT    NOT NULL DEFAULT '',        -- 答案解析（可空）
  category    TEXT    NOT NULL DEFAULT '',        -- 分类/知识点，例如「安全生产」
  difficulty  INTEGER NOT NULL DEFAULT 1,         -- 难度 1-5
  active      INTEGER NOT NULL DEFAULT 1,         -- 1 参与抽题 / 0 暂时下架
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_questions_category ON questions(category);
CREATE INDEX IF NOT EXISTS idx_questions_active   ON questions(active);

-- 4. 管理员发布的考试（一场考试 = 一组固定题目 + 截止时间）
--    注意：已上线的旧库请改用 schema-v2.sql 增量升级，不要重跑本文件到旧库
CREATE TABLE IF NOT EXISTS exams (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT    NOT NULL,                   -- 考试名称
  description   TEXT    NOT NULL DEFAULT '',        -- 说明文字
  question_ids  TEXT    NOT NULL DEFAULT '[]',      -- JSON 数组，顺序就是卷面顺序
  pass_score    INTEGER NOT NULL DEFAULT 60,        -- 及格线（百分制）
  deadline      INTEGER NOT NULL,                   -- 截止时间（毫秒时间戳）
  audience      TEXT    NOT NULL DEFAULT 'all',     -- all 全员 / pick 指定人员
  assignee_ids  TEXT    NOT NULL DEFAULT '[]',      -- audience=pick 时的用户 id 列表
  active        INTEGER NOT NULL DEFAULT 1,         -- 1 有效 / 0 已删除
  created_by    INTEGER NOT NULL DEFAULT 0,         -- 发布人 user id
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exams_deadline ON exams(deadline);

-- 5. 一次答题（一场练习/考核）的总记录
CREATE TABLE IF NOT EXISTS runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL,
  mode         TEXT    NOT NULL DEFAULT 'practice',  -- practice 练习 / exam 考试
  exam_id      INTEGER,                              -- 来自哪场考试，练习时为 NULL
  question_ids TEXT    NOT NULL,                     -- JSON 数组，本次抽到的题目 id
  total        INTEGER NOT NULL DEFAULT 0,           -- 总题数
  correct      INTEGER NOT NULL DEFAULT 0,           -- 答对题数
  score        INTEGER NOT NULL DEFAULT 0,           -- 得分（百分制）
  started_at   INTEGER NOT NULL,
  submitted_at INTEGER                               -- NULL 表示还没交卷
);
CREATE INDEX IF NOT EXISTS idx_runs_user ON runs(user_id, submitted_at);
CREATE INDEX IF NOT EXISTS idx_runs_exam ON runs(exam_id, user_id);

-- 6. 每一道题的作答明细（成绩记录和错题本都来自这里）
CREATE TABLE IF NOT EXISTS answers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id      INTEGER NOT NULL,
  user_id     INTEGER NOT NULL,
  question_id INTEGER NOT NULL,
  user_answer TEXT    NOT NULL DEFAULT '',    -- 用户选的答案，例如 'A' / 'AC' / 'T'
  is_correct  INTEGER NOT NULL DEFAULT 0,     -- 1 答对 / 0 答错
  answered_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_answers_run    ON answers(run_id);
CREATE INDEX IF NOT EXISTS idx_answers_user_q ON answers(user_id, question_id);

-- 7.（可选）管理员账号：第一个注册的账号会自动成为管理员，
--    之后想再加管理员，可以用注册页的「管理员注册码」注册。
