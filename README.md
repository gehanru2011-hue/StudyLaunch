# StudyLaunch · 日历驱动一键直达学习导航系统

**StudyLaunch** 是一款基于 **Apple HIG（Human Interface Guidelines）** 规范打造的「日历驱动 · 一键直达学习 · AI 讲课桥接 · 家长最高权限后台」个人学习导航 Web 应用。

> **隐私保护声明**：本开源仓库仅包含**通用示例课表（`data/schedule.json`）**与占位 Firebase 配置，不包含任何作者个人真实日程、账号邮箱或 API 密钥。你可以按照下方「自定义你的课表」章节，在 1 分钟内切换为你自己的课表与云端环境。

---

## 核心已开发功能一览

### 1. Apple 官网风格 UI 与自动折叠日历侧边栏
- **鼠标悬停自动展开 / 移开自动折叠侧边栏**（桌面端）：平时自动折叠为 76px 纤薄毛玻璃状态栏（展示当日日期、完成数与学科课程圆点），鼠标移入自动以 Apple Spring 曲线（`cubic-bezier(0.22, 1, 0.36, 1)`）平滑展开完整日历，移开后自动收起；支持一键「固定侧边栏」切换。
- **Retina 物理发丝线边框**：在 2x/3x 高分屏自动启用 `0.5px` 边框与毛玻璃导航栏，遵循 44×44pt 触控热区与 `prefers-reduced-motion` 无障碍规范。

### 2. 双模式日历数据源与时区校准
- **开箱即用快照**：默认读取 `data/schedule.json`，零登录即可体验完整流程。
- **拖拽导入 `.ics` 日历**：支持直接把 Apple 日历 / Google 日历 / 钉钉导出的 `.ics` 文件拖入日程栏解析更新。
- **Google Calendar OAuth 实时同步**：支持前端 Google OAuth（`calendar.events.readonly`）一键拉取个人主日历。
- **时区硬性校准**：默认按 `Asia/Shanghai (UTC+8)` 解析与展示，自动修正 `UTC+9` 等偏移，顶部支持多时区实时切换。
- **智能事件分类**：自动识别学科课、习题巩固、复习消化、特殊活动与日常作息（支持作息显隐与空课程日引导）。

### 3. 一键直达视频播放（B 站口碑优选 + 国家中小学智慧教育平台）
- **零二次点击直达 B 站视频**（`server/bilibiliService.ts`）：实时检索 B 站真实视频，内置**知识点相关性硬过滤门** + 高口碑学科 UP 主加权 + 可选 GPT 智能择优（严格限定在真实候选 `bvid` 内，绝不编造链接），点击直接跳入视频播放页。
- **国家中小学智慧教育平台真实播放页解析**（`server/smartEduService.ts`）：对接官方课程目录解析真实可播放的 `classActivity?activityId=...` 链接，自动避开非视频类拓展阅读。

### 4. Gemini Search Grounding 学习直达包 + AI 讲课桥接
- **Gemini 实时检索学习直达包**（`server/geminiService.ts`）：调用 Gemini API（启用 Google Search Grounding）整理 3 条核心考点、权威资料直达链接与可勾选自测动作；所有外部链接严格区分 `grounded_verified` 与 `search_redirect`，绝不编造 URL。
- **三种风格 AI 讲课提示词生成器**（`src/utils/tutorPrompt.ts`）：一键生成「苏格拉底启发式」「考纲精讲提分」「通俗故事类比」专属讲课 Prompt。
- **多通道 GPT 课堂桥接**：
  - 官方 **Sign in with ChatGPT**（对齐 OpenAI OIDC + PKCE + `/v1/responses` 方案，支持直接使用个人 ChatGPT 订阅额度）；
  - **OpenRouter OAuth PKCE** 一键连接；
  - 自定义 OpenAI / 兼容中转站接口（仅存浏览器 `sessionStorage`，不写入代码库）。

### 5. 本地打卡双向确认/取消 + 手动同步进度 + 专注计时与透明监考
- **确认打卡 / 取消打卡**：点击课程卡片即可确认完成，再次点击可取消打卡，即时同步至后台与云端。
- **顶部「同步进度」实体按钮**：一键手动提交当前全部打卡、自测清单与专注切屏统计至后端与 Firestore，返回真实落库状态与累计完成节数。
- **专注计时与温和切屏统计**（`src/hooks/useStudyFocusTimer.ts`）：仅在专注计时器运行时监听 `visibilitychange` 与 `beforeunload`，记录切出次数与累计离开时长，并提供沉浸专注遮罩（`ZenFocusOverlay`）。
- **透明授权监考截屏（可选）**：桌面端学生主动点击「开启监考截屏」并完成浏览器官方 `getDisplayMedia()` 授权后，计时期间切屏将在 800ms 后截取压缩缩略图（宽 ≤ 640px、≤ 120KB）上传至家长后台（最多保留最近 15 条，支持一键清空）；未授权或手机端自动降级为纯时间轴记录。

### 6. 家长管理员最高权限后台（跨设备密码保护）
- **首次设置密码 + 后续密码登录**（`server/parentPortalService.ts`）：采用 `scrypt` + 16 字节随机盐哈希存储，签发 `HttpOnly` HMAC-SHA256 会话 Cookie（7 天有效）。
- **实时看板（每 5 秒自动刷新）**：展示寒假/冲刺总进度、今日打卡完成度、自测清单完成数、每日打卡趋势、各学科完成度与切屏监考画廊。
- **后台管理员最高权限控制中心**：
  - **权限策略开关**：控制「允许学生自行打卡」「允许学生取消打卡」「专注监考强提醒」；
  - **直接核销 / 取消 / 一键重置进度**：管理员按日期直接勾选或取消任意课程进度，采用 `adminRevision` 版本权威机制，修改后学生端自动同步，旧缓存无法覆盖管理员裁决。

---

## 目录结构

```text
.
├── data/
│   ├── schedule.json                # 默认课表（开源版为通用示例，可自行替换）
│   └── schedule.example.json        # 课表数据结构模板
├── server/
│   ├── index.ts                     # Express 5 后端 API 与静态资源托管
│   ├── geminiService.ts             # Gemini Search Grounding 学习直达包
│   ├── bilibiliService.ts           # B 站高口碑视频检索与相关性过滤
│   ├── smartEduService.ts           # 国家中小学智慧教育平台视频解析
│   ├── chatgptPlanService.ts        # OpenAI Sign in with ChatGPT 桥接
│   ├── gptBridgeService.ts          # OpenRouter / OpenAI 兼容问答桥接
│   ├── parentPortalService.ts       # 家长管理员后台、权限策略与监考持久化
│   └── calendarAdapter.ts           # Google Calendar 服务端只读同步适配器
├── src/
│   ├── App.tsx                      # 主应用与 Apple 自动折叠日历侧边栏
│   ├── index.css                    # Apple HIG 样式令牌与弹簧动画系统
│   ├── components/
│   │   ├── HeaderBar.tsx            # 顶栏（日期、时区、手动同步、后台入口）
│   │   ├── ScheduleTimeline.tsx     # 日程时间轴（直达视频、确认/取消打卡）
│   │   ├── LearningPackPanel.tsx    # 学习直达包、专注计时与 AI 课堂面板
│   │   ├── ParentDashboard.tsx      # 家长管理员最高权限后台与监考画廊
│   │   ├── AiTutorBridgePanel.tsx   # GPT 桥接课堂组件
│   │   ├── ZenFocusOverlay.tsx      # 沉浸式专注空间
│   │   └── Modals.tsx               # 设置与手动添加任务原生 <dialog>
│   ├── hooks/
│   │   └── useStudyFocusTimer.ts    # 专注计时、切屏统计与透明授权截屏
│   └── services/
│       ├── firebase.ts              # Firebase Auth & Firestore 同步封装
│       └── googleAuth.ts            # Google Calendar OAuth 客户端封装
├── firestore.rules                  # Firestore 安全规则
├── firebase-applet-config.json      # Firebase 前端配置占位文件
└── tests/core.test.ts               # 核心工具单元测试
```

---

## 快速开始与自定义指南

### 1. 本地安装与启动
```bash
npm install
npm run dev
```
默认前端运行在 Vite 开发端口，后端 Express 运行在 `8080` 端口。生产构建与运行：
```bash
npm run typecheck
npm test
npm run build
npm start
```

### 2. 自定义你自己的课表（三种方式任选）
1. **方式一（最简单）**：直接在页面中点击 **「导入 .ics 日历」** 或将 `.ics` 文件拖拽到左侧日历栏。
2. **方式二（直接改源码）**：编辑 `data/schedule.json`（格式参考 `data/schedule.example.json`），填入你自己的课程日期、时间、标题、学科与知识点描述。
3. **方式三（Google 日历实时同步）**：将你自己的 Firebase Web App 配置填入 `firebase-applet-config.json`，开启 Google Sign-In 后点击顶部 **「同步 Google 日历」**。

### 3. 可选环境变量（`.env`）
```env
# 服务端 Gemini API Key（启用 Google Search Grounding 学习直达包）
GEMINI_API_KEY=your_gemini_api_key

# 可选：服务端 OpenAI 兼容 Key（用于 B 站口碑视频 GPT 优选与课堂问答）
OPENAI_API_KEY=your_openai_api_key

# 可选：Google Cloud 项目 ID（用于 Cloud Run + Firestore 持久化家长后台）
GOOGLE_CLOUD_PROJECT=your-gcp-project-id
```

### 4. 部署到 Google Cloud Run
```bash
npm run build
npm prune --omit=dev
gcloud run deploy studylaunch \
  --source . \
  --region us-west1 \
  --allow-unauthenticated
```

---

## License
MIT
