# 嘿煤球

轻社交 · 真实连接 — 嘿煤球概念 Demo，现已升级为完整前后端 + PostgreSQL + Docker 部署。

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React 19 + TypeScript + Vite + Tailwind CSS |
| 后端 | Express + PostgreSQL |
| AI | Google Gemini（可选，无 Key 时使用规则回复） |
| 部署 | Docker Compose |

## 功能清单

- 用户资料持久化（PostgreSQL）
- 活动发现 / 创建 / 加入 / 退出
- 周二匹配 + 随机匹配沙盒
- 匹配好友私聊（数据库存储）
- 煤球喂养养成游戏（+XP 升级）
- AI 心情树洞 / 今日运势 / 建议反馈
- 煤球等级与 XP 系统

## 微信小程序

项目已包含完整微信小程序代码，位于 `miniprogram/` 目录。

### 导入步骤

1. 下载并安装 [微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)
2. 选择「导入项目」，目录指向本项目根目录（含 `project.config.json`）
3. AppID 可先用测试号 `touristappid`，正式发布需替换 `project.config.json` 中的 `appid`
4. 确保后台已启动：**http://localhost:8080**（会员登记 / 管理后台）
5. 开发者工具 → **详情 → 本地设置 → 勾选「不校验合法域名、web-view、TLS 版本以及 HTTPS 证书」**

小程序 API 地址见 `miniprogram/utils/config.js`（开发环境 `http://localhost:8080`）。

### 微信开发者工具 CLI（Windows）

在项目根目录运行：

    npm run mp:cli -- open
    npm run mp:cli -- islogin
    npm run mp:cli -- preview

三条命令分别打开当前项目、检查开发者工具登录状态、生成小程序预览。首次使用时，请在微信开发者工具中登录，并在「设置 → 安全设置」开启服务端口。脚本通过 Windows 安装记录定位 cli.bat，也可通过环境变量 WECHAT_DEVTOOLS_CLI 指定完整路径。

### 小程序页面

| 页面 | 功能 |
|------|------|
| 首页 | 周二匹配、发现活动、互动舱入口 |
| 活动 | 活动列表、加入/退出、发起活动 |
| 我的 | 资料编辑、统计数据、匹配结果 |
| 匹配中/成功 | 周二匹配流程 |
| 互动舱 | 树洞聊天、运势、喂养、建议 |
| 好友聊天 | 匹配成功后私聊 |

### Logo

品牌 Logo 位于 `miniprogram/assets/logo.png`（已替换为用户提供的煤球形象）。

### 生产部署

1. 将后端部署到 HTTPS 域名
2. 修改 `miniprogram/utils/config.js` 中的 `PROD_BASE`
3. 在微信公众平台 → 开发管理 → 服务器域名，添加 request 合法域名

---

## 后台对接

本仓库为**微信小程序**代码。会员资料登记、管理后台、周二匹配等 API 由独立后台提供，开发环境地址：

**http://localhost:8080**

管理后台示例：`http://localhost:8080/admin-shell.html#member-manage`

---

## 本地开发（可选 Web Demo）

如需运行仓库内 React Demo（非小程序必需）：

```bash
npm install
npm run dev
```

## API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/health | 健康检查 |
| GET/PUT | /api/user | 用户资料 |
| GET/POST | /api/events | 活动列表 / 创建 |
| POST | /api/events/:id/join | 加入活动 |
| POST | /api/events/:id/leave | 退出活动 |
| GET/POST | /api/matches/tuesday | 周二匹配 |
| POST | /api/matches/random | 随机匹配 |
| PUT | /api/matches/:id/status | 接受/拒绝匹配 |
| GET/POST | /api/matches/:id/messages | 好友私聊 |
| POST | /api/feed | 喂养煤球 |
| POST | /api/chat | AI 树洞聊天 |
| POST | /api/fortune | AI 运势 |
| POST | /api/suggest | AI 建议回复 |

## 环境变量

见 `.env.example`：

- `DATABASE_URL` — PostgreSQL 连接字符串
- `GEMINI_API_KEY` — Gemini AI Key（可选）
- `PORT` — 服务端口，默认 8080
