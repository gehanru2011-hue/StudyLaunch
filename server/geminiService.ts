import { GoogleGenAI } from "@google/genai";
import type { DirectResource, GeminiLearningPack, StudyEvent } from "../src/types/study.js";
import { buildSearchRedirectResources } from "../src/utils/fallbackPack.js";

export const DEFAULT_GEMINI_MODEL = "gemini-helium";

interface ParsedModelPayload {
  topicSummary?: string | string[];
  practiceChecklist?: string[];
  caveats?: string;
  resourceNotes?: Array<{
    url?: string;
    title?: string;
    platform?: string;
    reason?: string;
  }>;
}

interface VerifiedCitation {
  url: string;
  title: string;
}

function inferPlatformFromUrl(url: string, title = ""): string {
  const lower = `${url} ${title}`.toLowerCase();
  if (lower.includes("smartedu.cn")) return "国家中小学智慧教育平台";
  if (lower.includes("bilibili.com")) return "Bilibili";
  if (lower.includes("pep.com.cn") || lower.includes("人教")) return "人民教育出版社";
  if (lower.includes("zxxk.com") || lower.includes("学科网")) return "学科网";
  if (lower.includes("zhihu.com")) return "知乎专栏";
  if (lower.includes("khanacademy")) return "可汗学院";
  if (lower.includes("baike.baidu.com")) return "百度百科";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "权威学习来源";
  }
}

function extractJsonObject(rawText: string): ParsedModelPayload | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as ParsedModelPayload;
  } catch {
    return null;
  }
}

/**
 * Extract verified Google Search Grounding citations & search queries from Interactions API steps.
 */
function extractGroundingMetadata(interaction: unknown): {
  citations: VerifiedCitation[];
  queries: string[];
  outputText: string;
} {
  const citationsMap = new Map<string, VerifiedCitation>();
  const queries: string[] = [];
  const textChunks: string[] = [];

  const obj = interaction as {
    output_text?: string | null;
    steps?: Array<{
      type?: string;
      arguments?: { queries?: string[] };
      content?: Array<{
        type?: string;
        text?: string;
        annotations?: Array<{
          type?: string;
          url?: string;
          title?: string;
        }>;
      }>;
    }>;
  };

  for (const step of obj.steps ?? []) {
    if (step.type === "google_search_call" && Array.isArray(step.arguments?.queries)) {
      for (const q of step.arguments.queries) {
        if (typeof q === "string" && q.trim()) {
          queries.push(q.trim());
        }
      }
    }
    if (step.type === "model_output" && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item.type === "text" && typeof item.text === "string") {
          textChunks.push(item.text);
        }
        if (Array.isArray(item.annotations)) {
          for (const ann of item.annotations) {
            if (
              ann.type === "url_citation" &&
              typeof ann.url === "string" &&
              /^https?:\/\//i.test(ann.url)
            ) {
              if (!citationsMap.has(ann.url)) {
                citationsMap.set(ann.url, {
                  url: ann.url,
                  title: (ann.title || inferPlatformFromUrl(ann.url)).trim(),
                });
              }
            }
          }
        }
      }
    }
  }

  const outputText =
    typeof obj.output_text === "string" && obj.output_text.trim()
      ? obj.output_text
      : textChunks.join("\n");

  return {
    citations: Array.from(citationsMap.values()),
    queries: Array.from(new Set(queries)),
    outputText,
  };
}

export async function fetchGeminiLearningPack(
  event: StudyEvent,
  apiKey: string
): Promise<GeminiLearningPack> {
  const client = new GoogleGenAI({ apiKey });

  const prompt = [
    "你是中国高中（高一新教材人教版优先）学科学习导航助手。",
    "请使用 Google Search 实时检索以下学习任务对应的权威教材章节、同步微课（如国家中小学智慧教育平台、Bilibili 优质公开课、人教社/权威教研资料）与核心考点。",
    "",
    `课程标题：${event.title}`,
    `所属学科：${event.subject}`,
    `任务类型：${event.category}`,
    `知识点说明：${event.description}`,
    "",
    "严格要求：",
    "1. 绝不编造任何 URL、教材页码或未检索到的事实；如果检索结果有限，请在 caveats 中如实说明。",
    "2. 返回纯 JSON 对象（不要多余解释），结构如下：",
    '{',
    '  "topicSummary": ["考点1（简洁清晰）", "考点2", "考点3"],',
    '  "practiceChecklist": ["自测动作1", "自测动作2", "自测动作3"],',
    '  "resourceNotes": [',
    '    { "title": "资源标题", "platform": "平台名", "url": "仅填写搜索结果中真实存在的URL，否则留空", "reason": "一句话推荐理由" }',
    "  ],",
    '  "caveats": "如有教材版本差异（人教A/B版等）或检索范围限制请写明，无则留空字符串"',
    "}",
  ].join("\n");

  // Use Interactions API with google_search tool and current gemini-helium model
  const interaction = await client.interactions.create({
    model: DEFAULT_GEMINI_MODEL,
    input: prompt,
    tools: [{ type: "google_search" }],
    store: false,
  });

  const { citations, queries, outputText } = extractGroundingMetadata(interaction);
  const parsed = extractJsonObject(outputText);

  // Build topicSummary (3 concise bullet points)
  let topicSummary = "";
  if (Array.isArray(parsed?.topicSummary) && parsed.topicSummary.length > 0) {
    topicSummary = parsed.topicSummary
      .slice(0, 3)
      .map((line) => (line.startsWith("•") ? line : `• ${line}`))
      .join("\n");
  } else if (typeof parsed?.topicSummary === "string" && parsed.topicSummary.trim()) {
    topicSummary = parsed.topicSummary.trim();
  } else if (outputText.trim()) {
    topicSummary = outputText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 3)
      .map((l) => (l.startsWith("•") ? l : `• ${l}`))
      .join("\n");
  } else {
    topicSummary = `• ${event.title}\n• ${event.description}`;
  }

  // Build verified resources strictly from Grounding url_citation annotations
  const noteByUrl = new Map<string, { title?: string; platform?: string; reason?: string }>();
  for (const note of parsed?.resourceNotes ?? []) {
    if (note.url && /^https?:\/\//i.test(note.url)) {
      noteByUrl.set(note.url.trim(), note);
    }
  }

  const verifiedResources: DirectResource[] = citations.slice(0, 5).map((cit) => {
    const matchedNote = noteByUrl.get(cit.url);
    const platform = matchedNote?.platform || inferPlatformFromUrl(cit.url, cit.title);
    return {
      title: matchedNote?.title || cit.title,
      platform,
      url: cit.url,
      sourceType: "grounded_verified",
      reason:
        matchedNote?.reason ||
        "经 Google Search Grounding 实时检索验证的外部学习来源。",
    };
  });

  // Always supplement with transparent search-redirect links if grounded links < 3
  const fallbackRedirects = buildSearchRedirectResources(event);
  const existingPlatforms = new Set(verifiedResources.map((r) => r.platform));
  const combinedResources: DirectResource[] = [...verifiedResources];
  for (const redirect of fallbackRedirects) {
    if (combinedResources.length >= 4) break;
    if (!existingPlatforms.has(redirect.platform)) {
      combinedResources.push(redirect);
    }
  }

  const practiceChecklist =
    Array.isArray(parsed?.practiceChecklist) && parsed.practiceChecklist.length > 0
      ? parsed.practiceChecklist.slice(0, 3)
      : [
          `通读「${event.title}」核心概念并闭卷复述关键结论`,
          "独立完成 2-4 道本节同步基础与变式习题",
          "整理本节 1-2 个高频易错点到错题本",
        ];

  const caveatParts: string[] = [];
  if (parsed?.caveats && parsed.caveats.trim()) {
    caveatParts.push(parsed.caveats.trim());
  }
  if (verifiedResources.length === 0) {
    caveatParts.push(
      "本次 Google Search Grounding 未返回可直接引用的外部直链，下方资源已自动回退为站内精准检索跳转（search_redirect）。"
    );
  }

  return {
    eventId: event.id,
    fetchedAt: new Date().toISOString(),
    topicSummary,
    directResources: combinedResources,
    practiceChecklist,
    caveats: caveatParts.length > 0 ? caveatParts.join(" ") : undefined,
    modelUsed: DEFAULT_GEMINI_MODEL,
    searchQueries: queries.length > 0 ? queries : undefined,
  };
}
