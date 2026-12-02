# 升级说明 v2：个人主页 + 待办考试

> 这次在已经上线的 `https://quiz-site-4s6.pages.dev` 上新增两块能力：**个人主页**（我的成绩、错题本搬进去，外加概览、改密码、错题重练、导出成绩、深色模式）和**待办考试**（管理员发布固定题目的考试，员工点进去考，逾期自动关闭）。管理员的个人主页里还多了**用户管理**（停用/启用、重置密码、删除账号）。

---

## ⚠️ 顺序不能反：先改数据库，再传代码

新代码会读取一个旧库里还不存在的字段。**先跑 SQL，再上传文件**；反了的话「我的成绩」和「待办考试」会报错。

---

## 第一步：升级数据库（5 分钟，只做一次）

1. 打开 Cloudflare 控制台 → 左侧 **Storage & Databases → D1 SQL Database** → 点 `quiz-db`
2. 点 **Console** 标签（有的界面叫 **Query** 或 **SQL**）
3. 把下面**整段**复制进去（连注释都没有，压成一行也不会出错）：

```sql
CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  question_ids TEXT NOT NULL DEFAULT '[]',
  pass_score INTEGER NOT NULL DEFAULT 60,
  deadline INTEGER NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all',
  assignee_ids TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exams_deadline ON exams(deadline);
ALTER TABLE runs ADD COLUMN exam_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_runs_exam ON runs(exam_id, user_id);
```

4. 点 **Execute**（执行）
5. **成功的样子**：页面显示 `4 statements executed` 或每行返回 `success`，没有红字。

**如果报错 `duplicate column name: exam_id`**：说明之前已经加过了，忽略即可，其它三句已经生效。
**如果报错别的**：把红字截图发我，不要继续往下做。

> 想验证是否成功：在同一个 Console 里执行 `SELECT name FROM sqlite_master WHERE type='table';`，结果里应该多出一个 `exams`。

---

## 第二步：上传代码（约 15 分钟）

手机或电脑都可以，下面以电脑 GitHub 网页版为准。

### 2.1 先看要传哪些文件

**新增 8 个文件**（GitHub 里原来没有，要新建）：

| # | 文件路径（在仓库里的位置） | 作用 |
|---|---|---|
| 1 | `public/profile.html` | 个人主页 |
| 2 | `public/profile.js` | 个人主页逻辑 |
| 3 | `public/theme.js` | 深色模式 |
| 4 | `functions/api/exams.js` | 我的考试列表 / 进入考试 |
| 5 | `functions/api/password.js` | 修改密码 |
| 6 | `functions/api/profile/stats.js` | 概览数据 |
| 7 | `functions/api/admin/exams.js` | 考试发布与管理 |
| 8 | `schema-v2.sql` | 上面那段 SQL 的存档（传不传都行） |

**修改 13 个文件**（GitHub 里已经有了，要覆盖）：

| # | 文件路径 | 改了什么 |
|---|---|---|
| 1 | `public/styles.css` | 深色模式 + 新样式 |
| 2 | `public/app.html` | 去掉成绩/错题本标签，加「我的」入口 |
| 3 | `public/app.js` | 支持考试模式、错题重练 |
| 4 | `public/index.html` | 登录页加深浅色按钮 |
| 5 | `public/admin.html` | 去掉「员工」，加「考试管理」 |
| 6 | `public/admin.js` | 考试发布界面 |
| 7 | `functions/api/_middleware.js` | 登录态里带注册时间 |
| 8 | `functions/api/quiz.js` | 支持 `from=wrong` 错题重练 |
| 9 | `functions/api/submit.js` | 考试交卷返回及格结果 |
| 10 | `functions/api/records.js` | 成绩里带考试名称与按时/逾期 |
| 11 | `functions/api/admin/users.js` | 修复 bug + 停用/重置密码/删除 |
| 12 | `schema.sql` | 全新库的建表脚本（可选） |
| 13 | `README.md` | 文档（可选） |

> 本地文件都在 `D:\Dsh-Work\Testweb Program\starter\` 里，路径和上面一一对应。

### 2.2 修改已有文件（13 个）

以 `public/app.js` 为例，其余 12 个照做：

1. 打开 `https://github.com/你的用户名/-quiz-site`
2. 点进 `public` 文件夹 → 点 `app.js`
3. 右上角铅笔图标 **Edit this file**
4. 在编辑区按 `Ctrl + A` 全选 → `Delete` 清空
5. 用记事本打开本地 `D:\Dsh-Work\Testweb Program\starter\public\app.js`，`Ctrl + A` 全选、`Ctrl + C` 复制
6. 粘到 GitHub 编辑区
7. 右上 **Commit changes** → 再点 **Commit changes**

重复 13 次。**每个文件都请确认「全选清空」再做，不要只改一半**。

### 2.3 新增 8 个文件

以 `public/profile.html` 为例：

1. 回到仓库首页 → 点进 `public` 文件夹
2. 右上 **Add file** → **Create new file**
3. 在文件名框（`Name your file...`）里输入 `profile.html`
4. 在编辑区粘贴本地文件内容
5. 拉到底 **Commit changes** → 再点 **Commit changes**

**两个需要注意的路径：**

- **`functions/api/profile/stats.js`** —— `profile` 这个文件夹还不存在。文件名框里直接输入 `profile/stats.js`（带斜杠），GitHub 会自动建文件夹。注意要先进到 `functions/api/` 里再点 Add file。
- **`schema-v2.sql`** 在仓库根目录，不是 `public/` 里。

### 2.4 等它自动部署

全部提交完后，Cloudflare 会自动重新部署：

1. 打开 Cloudflare → **Workers & Pages** → 点 `quiz-site`
2. **Deployments** 标签，最上面应该出现一条新的、状态是 `Building` → `Success`
3. 如果显示失败，点进去看红字，截图发我

通常 1–2 分钟完成。

---

## 第三步：验证（5 分钟）

### 3.1 管

1. 用 `testadmin` 登录 → 点右上角 **我的**
2. 能看到 **概览 / 待办考试 / 我的成绩 / 错题本 / 账号 / 用户管理** 六个标签
3. 点 **用户管理** → 应该能看到员工列表（**这是以前 500 报错的地方，现在正常了**）
4. 点右上角 🌙 → 整站变深色，刷新后仍是深色

### 3.2 发一场考试

1. 进 **题库管理 → 考试管理**
2. 填：
   - 考试名称：`测试考核`
   - 及格线：`60`
   - 截止时间：选明天（默认已经是 7 天后）
   - 发布范围：`全部员工`
   - 选题方式：`按分类随机抽题`，分类选你的分类，数量 `5`
3. 点 **发布考试**
4. 下面表格里应出现这场考试，完成列显示 `0 / 3`

### 3.3 用员工身份考一次

1. 退出 → 用普通员工账号登录 → 点 **我的**
2. **概览**：待办考试提示条出现「你有 1 场考试还没完成」
3. 点 **待办考试** → 卡片显示题数、及格线、截止时间 → 点 **开始考试**
4. 交卷 → 顶部显示分数 + 「考试通过 / 未通过」
5. 回 **待办考试**：状态变成「已通过」，再点已经没有入口了
6. 回管理员 **考试管理** → 点这场考试的 **查看名单** → 那个员工状态是「已通过」

### 3.4 顺手试三个新功能

- **错题本 → 用错题组一套卷子**：只出你错过的题
- **我的成绩 → 导出 CSV**：用 Excel 打开，中文不乱码
- **账号 → 修改密码**：改完会自动跳回登录页，用新密码能登进去

---

## 以后怎么用

### 管理员发考试

**题库管理 → 考试管理**：
- **按分类随机抽题**：填分类 + 数量，发布时抽一次，所有人拿到同一套（推荐日常用）
- **手动勾选题目**：适合只考某几道特定的题，搜索后逐条勾选
- **发布范围**：全员 / 指定人员（指定人员时勾选具体的人）
- **截止时间**：到点后员工那边入口自动变灰，不能再考
- **只能考一次**：交卷后再进会提示「已提交过」
- **中途退出不丢机会**：没交卷就关掉，再点「继续作答」还能接着做

### 员工怎么用

登录后**首页直接就能看到待办考试**（在「开始一次自由练习」下方，点「开始考试」进去）；想看自己的数据和错题，点右上角 **我的**。平时想随便刷题点「开始答题」。

### 用户管理

**我的 → 用户管理**：
- **停用**：离职/调岗用。点了之后对方**立即**被踢下线，且无法再登录。想恢复点「启用」
- **重置密码**：生成一个 8 位临时密码，会自动复制到剪贴板，你转告本人即可，旧密码立即失效
- **删除**：⚠️ 会连这个人的所有成绩和错题一起删掉，**不可恢复**。需要手动输入登录名确认。建议只用于「注册错了的账号」，正常离职用「停用」

---

## 出问题了怎么办

| 现象 | 原因 | 怎么办 |
|---|---|---|
| 打开「我的成绩」报错 | 第一步 SQL 没执行或没执行成功 | 回第一步重做 |
| 打开「待办考试」报错 | 同上 | 同上 |
| 点「用户管理」还是报错 | `functions/api/admin/users.js` 没传成功 | 重新上传这个文件 |
| 页面样式乱了/没有深色按钮 | `public/styles.css` 或 `public/theme.js` 没传 | 重新上传 |
| 发布考试提示 405 | `functions/api/admin/exams.js` 没传到位 | 确认路径是 `functions/api/admin/exams.js` |
| 登录后又跳回登录页 | 部署还没完成 | 等 2 分钟刷新 |

**想整套回退**：数据库那边加的字段删不掉，但**不影响旧代码运行**——旧代码不会读 `exam_id`。所以只要把 13 个「修改」的文件换回旧版本即可。所以**上传前建议先把当前这 13 个文件复制一份留底**（在 GitHub 上点文件 → Raw → 右键另存）。

---

## 附：这次顺手修掉的 bug

`/api/admin/users` 里的变量名写错了（`env.DB` 应为 `context.env.DB`），导致旧版本里点「员工」标签一定报 500。这次一并修好了。

