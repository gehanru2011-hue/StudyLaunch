import type { DirectResource, GeminiLearningPack, StudyEvent } from "../types/study.js";

/**
 * Clean a course title into a concise search keyword suitable for educational platforms.
 */
export function buildSearchKeyword(event: StudyEvent): string {
  const cleaned = event.title
    .replace(/^\[?Day\s*\d+[^\]]*\]?\s*/i, "")
    .replace(/^[📘🧪🗺️⚡🔤📜📖✍️🎯🟢⏰☕🍱🍵🏃🌙🚀]+\s*/u, "")
    .trim();
  const prefix =
    event.subject !== "综合" && event.subject !== "其他" && !cleaned.includes(event.subject)
      ? `高中${event.subject} `
      : "高中 ";
  return `${prefix}${cleaned}`.trim();
}

/**
 * Build honest search-redirect URLs (never fabricated direct article/video URLs).
 */
export function buildSearchRedirectResources(event: StudyEvent): DirectResource[] {
  const keyword = buildSearchKeyword(event);
  const encoded = encodeURIComponent(keyword);

  if (event.category === "special") {
    const list: DirectResource[] = [];
    if (event.specialUrl) {
      list.push({
        title: event.specialUrlLabel || "官方活动专题入口",
        platform: "官方入口",
        url: event.specialUrl,
        sourceType: "grounded_verified",
        reason: "官方赛事/活动既定入口（不混入普通学科检索）。",
      });
    }
    list.push({
      title: `检索「${event.title}」直播回放与规则解析`,
      platform: "Bilibili",
      url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(event.title)}`,
      sourceType: "search_redirect",
      reason: "站内精准检索跳转：快速查找 Kickoff 赛季规则解析与战队分享。",
    });
    return list;
  }

  return [
    {
      title: `检索「${keyword}」同步微课`,
      platform: "国家中小学智慧教育平台",
      url: `https://basic.smartedu.cn/search?keyword=${encoded}`,
      sourceType: "search_redirect",
      reason: "站内精准检索跳转：教育部官方教材同步微课与基础习题。",
    },
    {
      title: `检索「${keyword}」名师精讲`,
      platform: "Bilibili",
      url: `https://search.bilibili.com/all?keyword=${encoded}`,
      sourceType: "search_redirect",
      reason: "站内精准检索跳转：高一同步重难点视频讲解与典型例题拆解。",
    },
    {
      title: `检索「${keyword}」电子课本与知识梳理`,
      platform: "人教社/权威讲义",
      url: `https://www.bing.com/search?q=${encodeURIComponent(`${keyword} 人教版 电子课本 知识点`)}`,
      sourceType: "search_redirect",
      reason: "站内精准检索跳转：对照人教版教材章节核对定义、例题与课后习题。",
    },
  ];
}

/**
 * Build a transparent offline / degraded learning pack derived strictly from the event's
 * own description and verified search-redirect links (no hallucinated facts or URLs).
 */
export function buildOfflineFallbackPack(
  event: StudyEvent,
  reasonNote?: string
): GeminiLearningPack {
  const parts = event.description
    .split(/[；;。\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const bulletPoints =
    parts.length >= 2
      ? parts.slice(0, 3).map((p) => `• ${p}`)
      : [
          `• 核心主题：${event.title}`,
          `• 学习范围：${event.description || "按教材当前章节顺序梳理基础概念与典型例题"}`,
          `• 复盘重点：完成本节核心概念自述，标记 1-2 个易错点并记录到错题本`,
        ];

  const checklist =
    event.category === "special"
      ? [
          "提前确认活动官方直播时间、入口链接与本地网络环境",
          "下载并初读官方赛季规则手册或活动日程说明",
          "记录 2-3 条核心观察或团队讨论要点",
        ]
      : event.category === "review"
      ? [
          "回看近 3 天错题，按错误原因（概念/计算/审题）归类",
          "闭卷默写本阶段高频公式、方程式或核心结论",
          "挑选 2 道代表性错题独立重做并核对步骤",
        ]
      : event.category === "practice"
      ? [
          `限时完成「${event.title}」对应基础与中档题`,
          "对照答案逐题订正，标出卡壳步骤",
          "提炼 1 条本节最容易忽略的限制条件或易错点",
        ]
      : [
          `通读教材「${event.title}」对应小节定义与例题`,
          "用自己的话复述本节 2-3 个核心概念或公式适用条件",
          "独立完成课后 2-4 道基础巩固题并核对过程",
        ];

  return {
    eventId: event.id,
    fetchedAt: new Date().toISOString(),
    topicSummary: bulletPoints.join("\n"),
    directResources: buildSearchRedirectResources(event),
    practiceChecklist: checklist,
    caveats:
      reasonNote ||
      "当前为离线/站内精准检索降级模式（未调用 Gemini 实时搜索）。上方考点仅提炼自日程描述，链接均为站内精准检索跳转；配置 GEMINI_API_KEY 后可启用 Google Search Grounding 实时检索。",
    modelUsed: "offline-fallback",
  };
}
