# 内部培训答题网站（starter）

Cloudflare Pages + Pages Functions + D1 的免服务器答题网站。零依赖、免构建，`public/` 直接发布。

## 目录

- `public/` 静态页面（登录、答题、题库管理）
- `functions/api/` 后端接口（Pages Functions）
- `schema.sql` 建表脚本（在 D1 控制台执行）

## 三条命令本地跑起来

```bash
npm install
# 先把 wrangler.toml 里 d1_databases 三行注释打开并填入数据库 ID
npx wrangler pages dev public
```

## 部署

```bash
npx wrangler login
npx wrangler pages deploy public --project-name=quiz-site
```

部署后到 Pages 控制台 **Settings → Bindings** 绑定 D1（变量名必须是 `DB`），再重试一次部署。

## 接口一览

| 方法 | 路径 | 说明 | 权限 |
|---|---|---|---|
| POST | `/api/register` | 注册 | 公开 |
| POST | `/api/login` | 登录 | 公开 |
| POST | `/api/logout` | 退出 | 登录 |
| GET | `/api/me` | 当前用户 | 公开 |
| GET | `/api/quiz?count=10&category=` | 抽题开始答题 | 登录 |
| POST | `/api/submit` | 交卷判分 | 登录 |
| GET | `/api/records` | 我的成绩 | 登录 |
| GET | `/api/wrongbook` | 错题本 | 登录 |
| GET | `/api/categories` | 分类列表 | 公开 |
| GET/POST/DELETE | `/api/admin/questions` | 题库管理 | 管理员 |
| GET | `/api/admin/users` | 员工列表 | 管理员 |

## 第一个账号就是管理员

数据库为空时，注册的第一个账号自动获得 `admin` 角色。之后再要管理员，需要设置环境变量 `ADMIN_SETUP_CODE`，在注册页填这个码。

## 目录里还有什么

- `../Cloudflare答题网站搭建指南.md` —— 零基础分步操作手册
- `../题库导入模板.csv` —— Excel 题库模板
