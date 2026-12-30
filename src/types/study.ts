export type EventCategory = "study" | "practice" | "review" | "routine" | "special";

export type StudySubject =
  | "数学"
  | "化学"
  | "物理"
  | "地理"
  | "语文"
  | "英语"
  | "政治"
  | "历史"
  | "综合"
  | "其他";

export interface StudyEvent {
  id: string;
  dayLabel?: string;          // 如 "Day 1" | "Day 4 消化日1"
  date: string;               // "YYYY-MM-DD" (Asia/Shanghai)
  startTime: string;          // "HH:mm" (Asia/Shanghai)
  endTime: string;            // "HH:mm" (Asia/Shanghai)
  title: string;              // 如 "数学必修一 3.1 函数概念与表示"
  description: string;        // 完整知识点描述
  category: EventCategory;
  subject: StudySubject;
  completed: boolean;         // 本地 localStorage 持久化打卡状态
  specialUrl?: string;        // 特殊活动专属外部入口（如 FRC Kickoff）
  specialUrlLabel?: string;
}

export interface DirectResource {
  title: string;
  platform: string;           // 如 "国家中小学智慧教育平台" | "Bilibili" | "人教社/权威讲义"
  url: string;
  sourceType: "grounded_verified" | "search_redirect"; // 严禁伪造直链
  reason: string;
}

export interface GeminiLearningPack {
  eventId: string;
  fetchedAt: string;
  topicSummary: string;       // 3条核心考点速览（换行分隔或要点列表）
  directResources: DirectResource[];
  practiceChecklist: string[];// 对应本节的2-3个可勾选自测动作
  caveats?: string;           // 检索不足或版本差异提醒
  modelUsed?: string;         // 实际使用的模型（如 "gemini-helium" 或 "offline-fallback"）
  searchQueries?: string[];   // Google Search Grounding 实际执行的查询词
}

export type ScheduleSourceType = "snapshot" | "ics" | "google_calendar";

export interface ScheduleSourceMeta {
  type: ScheduleSourceType;
  label: string;
  updatedAt: string;
  eventCount: number;
  timezoneFixedCount?: number;
}

export type DisplayTimezone = "Asia/Shanghai" | "Asia/Tokyo" | "UTC";

export type FilterTab = "all" | "study" | "review" | "routine";

export interface ServerConfigStatus {
  hasServerGeminiKey: boolean;
  hasServerOpenAiKey?: boolean;
  geminiModel: string;
  googleCalendarConfigured: boolean;
  googleCalendarMode: "api" | "ics_url" | "none";
}

export interface BilibiliVideoCandidate {
  bvid: string;
  url: string;
  title: string;
  author: string;
  play: number;
  favorites: number;
  duration: string;
  isReputedCreator: boolean;
  reputationTag?: string;
}

export interface SmartEduVideoResult {
  activityId: string;
  title: string;
  materialTitle: string;
  url: string;
}

export interface BilibiliPickResult {
  bestVideo: BilibiliVideoCandidate;
  alternatives: BilibiliVideoCandidate[];
  smartEduVideo?: SmartEduVideoResult | null;
  reason: string;
  selectedBy: "gpt" | "reputation_rank";
  gptModel?: string;
  fetchedAt: string;
}

export interface DistractionRecord {
  awayCount: number;
  awaySec: number;
  focusSec: number;
}

export type AiProviderId =
  | "deepseek" | "gemini" | "claude" | "openai" | "openrouter"
  | "siliconflow" | "qwen" | "kimi" | "glm" | "xai" | "groq" | "ollama" | "custom";

export interface GptBridgeConfig {
  apiKey: string;
  provider: AiProviderId;
  baseUrl: string;
  model: string;
  connectedViaOAuth: boolean;
  customProviderName?: string;
}

export interface ChatGptPlanModelItem {
  id: string;
  name: string;
  contextWindow?: number;
}

export interface ChatGptPlanClientStatus {
  state: "disconnected" | "connected" | "sharing-disabled" | "reauth-required";
  email?: string;
  models?: ChatGptPlanModelItem[];
  usageSettingsUrl: string;
}
