# StudyLaunch · AI 协作与安全开发总则 (AGENTS.md)

本文件为所有接入本仓库的 AI 编程助手（Cursor / Claude Code / Codex / Antigravity / Copilot 等）的强制协作规范。**修改任何代码前，必须先通读本文件。**

---

## 1. 项目地图（先读代码，禁止凭记忆猜测）

- **技术栈**：React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Express 5（Node.js 24）+ Cloud Firestore + Chrome MV3 扩展
- **核心前端文件**：
  - `src/App.tsx`：主应用状态、自动折叠日历侧边栏、多学生 localStorage 命名空间、扩展 `postMessage` 桥接、云端与家长端同步
  - `src/index.css`：Apple HIG 设计令牌（`--hig-*`）、`.hig-glass` / `.hig-panel` / `.hig-card` / `.hig-segmented` / `.hig-pill-primary` / `.hig-shimmer`、`prefers-reduced-motion`
  - `src/components/HeaderBar.tsx`：顶部磨砂导航栏（日期切换、按当下进度继续、时区、进度环、手动同步、AI 排课·模板、Google 日历、云端账号、后台管理、设置）
  - `src/components/ScheduleTimeline.tsx`：左侧 Apple 风格悬停自动折叠日历（76px 折叠轨 ↔ 420px 展开，180ms 防抖，可固定）与打卡确认/取消
  - `src/components/LearningPackPanel.tsx`：右侧学习直达包（B 站口碑 UP 主直达、国家中小学智慧教育平台直达、专注计时、透明监考截屏、核心考点、自测清单）
  - `src/components/AiTutorBridgePanel.tsx`：应用内 AI 讲课桥接（优先 Sign in with ChatGPT OAuth，兼容 OpenRouter 与自定义 Key）
  - `src/components/DigestReviewPanel.tsx` + `src/utils/spacedRepetition.ts`：SM-2 间隔重复与消化日复习队列
  - `src/components/AiScheduleBuilderModal.tsx` + `src/data/scheduleTemplates.ts`：教材模板（人教 A/B、苏教、北师大）、AI 排课、提示词工坊、多学生档案
  - `src/components/ParentDashboard.tsx`：家长/管理员控制中心（最高权限策略、强制覆盖/重置打卡、实时进度与透明截屏查看）
- **核心后端文件**：
  - `server/index.ts`：Express 入口与所有 `/api/*` 路由
  - `server/chatgptPlanService.ts`：**受保护模块** — 官方 Sign in with ChatGPT (OAuth PKCE) 登录与 Responses API 调用
  - `server/parentPortalService.ts`：**受保护模块** — 家长认证（scrypt + HMAC Cookie）、管理员策略、409 冲突控制
  - `server/bilibiliService.ts` & `server/smartEduService.ts`：**受保护模块** — B 站口碑 UP 主精准召回与智慧教育平台直链
  - `server/aiScheduleService.ts`：AI 排课服务与本地教材引擎回退
- **浏览器伴随扩展**：
  - `extension/`（MV3：`manifest.json`、`background.js`、`content-study.js`、`popup.html/css/js`）

---

## 2. 红线铁律（违反即回滚）

### 2.1 只增不减（Additive Only）
- 严禁删除、隐藏或静默替换任何现有功能、按钮、API 路由或数据结构字段。
- 修改已有组件时，必须保持原有 Props 接口向后兼容；新增功能优先以独立组件、独立 Tab 或新增按钮接入。

### 2.2 界面保护（Apple HIG 一致性）
- 严禁推倒重做布局或更换主题风格，必须延续现有 Apple HIG 视觉语言（`#F5F5F7` 分组底色、`#0071E3` Apple Blue、`0.5px` Retina hairline、`.hig-panel` / `.hig-card` / `.hig-segmented` / `.hig-pill-primary`）。
- 严禁擅自调整 `HeaderBar.tsx` 现有按钮的顺序与中文文案，也不得破坏左侧日历「鼠标移入展开 / 移开 180ms 自动折叠 / 可固定」的交互逻辑。
- 如确需大幅调整界面布局，必须先向用户说明方案并获得明确同意。

### 2.3 Sign in with ChatGPT（OAuth）不可降级条款
- `server/chatgptPlanService.ts` 实现了基于官方 ChatGPT 账号登录（OAuth 2.0 + PKCE，`auth.openai.com`，scope 含 `chatgpt.tokens.use.direct`）的免 API Key 接入链路。
- **严禁**以“简化”“兼容”“避免 OAuth 复杂性”等理由将其删除、注释或降级为仅支持 OpenAI API Key。
- 允许的改动范围：仅限在其基础上做**增量优化**（例如：优化 token 刷新、补充错误提示、改进流式输出、增强 UI 状态展示、保留 API Key / OpenRouter 作为并列备选通道）。
- 自动化守护测试位于 `tests/core.test.ts`，任何破坏该链路的改动都会导致 `npm test` 失败。

### 2.4 受保护模块清单
以下模块在非明确需求下禁止重构或删除导出符号：
- `server/chatgptPlanService.ts`
- `server/parentPortalService.ts`
- `server/bilibiliService.ts`
- `server/smartEduService.ts`
- `src/utils/spacedRepetition.ts`
- `extension/*`
- `firestore.rules`

### 2.5 隐私与安全边界
- 严禁提交个人真实课表、个人邮箱、真实 GCP 项目 ID、Firebase 密钥、`.env*`、`.firebaserc`、`firebase-applet-config.json` 或任何硬编码 Token 到 Git 仓库。
- 监考功能仅限透明授权截屏（`getDisplayMedia`），严禁任何隐蔽录制或绕过浏览器权限的实现。

---

## 3. 标准开发与验收工作流

每次改动完成后，**必须依次执行**并通过以下检查，才能向用户汇报完成：

1. `npm run typecheck`（TypeScript 零错误）
2. `npm test`（全部单元测试通过，含 Sign in with ChatGPT 防降级测试）
3. `npm run build`（前端与服务端构建通过）
4. **交付说明要求**：
   - 明确列出修改了哪些文件、新增了什么功能、确认未删除哪些原有功能；
   - 严格区分「已实测验证」与「尚未在真实浏览器/真机验证」的项目；
   - 使用清晰的 `git commit` 提交改动，便于其他 AI 或维护者审查 `git diff`。
