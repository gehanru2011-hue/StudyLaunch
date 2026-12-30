import { GoogleGenAI } from "@google/genai";
import type { DirectResource, GeminiLearningPack, StudyEvent } from "../src/types/study.js";
import { buildSearchRedirectResources } from "../src/utils/fallbackPack.js";

export const DEFAULT_GEMINI_MODEL = "gemini-helium";

interface ParsedModelPayload {
  topicSummary?: string | string[];
  practiceChecklist?: string[];
  caveats?: string;
  resourceNotes?: Array<{ url?: string; title?: string; platform?: string; reason?: string }>;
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
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "权威学习来源"; }
}

function extractJsonObject(rawText: string): ParsedModelPayload | null {
  const fenced = rawText.trim().match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  const s = candidate.indexOf("{"), e = candidate.lastIndexOf("}");
  if (s === -1 || e <= s) return null;
  try { return JSON.parse(candidate.slice(s, e + 1)) as ParsedModelPayload; } catch { return null; }
}

function extractGroundingMetadata(interaction: unknown) {
  const citationsMap = new Map<string, { url: string; title: string }>();
  const queries: string[] = [], textChunks: string[] = [];
  const obj = interaction as {
    output_text?: string | null;
    steps?: Array<{
      type?: string;
      arguments?: { queries?: string[] };
      content?: Array<{ type?: string; text?: string; annotations?: Array<{ type?: string; url?: string; title?: string }> }>;
    }>;
  };
  for (const step of obj.steps ?? []) {
    if (step.type === "google_search_call" && Array.isArray(step.arguments?.queries)) {
      for (const q of step.arguments.queries) if (typeof q === "string" && q.trim()) queries.push(q.trim());
    }
    if (step.type === "model_output" && Array.isArray(step.content)) {
      for (const item of step.content) {
        if (item.type === "text" && typeof item.text === "string") textChunks.push(item.text);
        for (const ann of item.annotations ?? []) {
          if (ann.type === "url_citation" && typeof ann.url === "string" && /^https?:\/\//i.test(ann.url) && !citationsMap.has(ann.url)) {
            citationsMap.set(ann.url, { url: ann.url, title: (ann.title || inferPlatformFromUrl(ann.url)).trim() });
          }
        }
      }
    }
  }
  const outputText = typeof obj.output_text === "string" && obj.output_text.trim() ? obj.output_text : textChunks.join("\n");
  return { citations: Array.from(citationsMap.values()), queries: Array.from(new Set(queries)), outputText };
}

export async function fetchGeminiLearningPack(event: StudyEvent, apiKey: string): Promise<GeminiLearningPack> {
  const client = new GoogleGenAI({ apiKey });
  const prompt = [
    "你是中国高中（高一新教材人教版优先）学科学习导航助手。",
    "请使用 Google Search 实时检索以下学习任务对应的权威教材章节、同步微课（如国家中小学智慧教育平台、Bilibili 优质公开课、人教社/权威教研资料）与核心考点。",
    `\n课程标题：${event.title}\n所属学科：${event.subject}\n任务类型：${event.category}\n知识点说明：${event.description}\n`,
    '严格要求：\n1. 绝不编造任何 URL、教材页码或未检索到的事实；如果检索结果有限，请在 caveats 中如实说明。\n2. 返回纯 JSON 对象（不要多余解释），结构如下：\n{\n  "topicSummary": ["考点1（简洁清晰）", "考点2", "考点3"],\n  "practiceChecklist": ["自测动作1", "自测动作2", "自测动作3"],\n  "resourceNotes": [{ "title": "资源标题", "platform": "平台名", "url": "仅填写搜索结果中真实存在的URL，否则留空", "reason": "一句话推荐理由" }],\n  "caveats": "如有教材版本差异（人教A/B版等）或检索范围限制请写明，无则留空字符串"\n}',
  ].join("\n");

  const interaction = await client.interactions.create({ model: DEFAULT_GEMINI_MODEL, input: prompt, tools: [{ type: "google_search" }], store: false });
  const { citations, queries, outputText } = extractGroundingMetadata(interaction);
  const parsed = extractJsonObject(outputText);
  const bullet = (l: string) => (l.startsWith("•") ? l : `• ${l}`);
  const topicSummary = Array.isArray(parsed?.topicSummary) && parsed.topicSummary.length
    ? parsed.topicSummary.slice(0, 3).map(bullet).join("\n")
    : typeof parsed?.topicSummary === "string" && parsed.topicSummary.trim()
    ? parsed.topicSummary.trim()
    : outputText.trim()
    ? outputText.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 3).map(bullet).join("\n")
    : `• ${event.title}\n• ${event.description}`;

  const noteByUrl = new Map((parsed?.resourceNotes ?? []).filter((n) => n.url && /^https?:\/\//i.test(n.url)).map((n) => [n.url!.trim(), n]));
  const verifiedResources: DirectResource[] = citations.slice(0, 5).map((cit) => {
    const n = noteByUrl.get(cit.url);
    return { title: n?.title || cit.title, platform: n?.platform || inferPlatformFromUrl(cit.url, cit.title), url: cit.url, sourceType: "grounded_verified", reason: n?.reason || "经 Google Search Grounding 实时检索验证的外部学习来源。" };
  });

  const existingPlatforms = new Set(verifiedResources.map((r) => r.platform));
  const combinedResources = [...verifiedResources];
  for (const r of buildSearchRedirectResources(event)) {
    if (combinedResources.length >= 4) break;
    if (!existingPlatforms.has(r.platform)) combinedResources.push(r);
  }

  const practiceChecklist = Array.isArray(parsed?.practiceChecklist) && parsed.practiceChecklist.length
    ? parsed.practiceChecklist.slice(0, 3)
    : [`通读「${event.title}」核心概念并闭卷复述关键结论`, "独立完成 2-4 道本节同步基础与变式习题", "整理本节 1-2 个高频易错点到错题本"];
  const caveatParts = [parsed?.caveats?.trim() || "", verifiedResources.length === 0 ? "本次 Google Search Grounding 未返回可直接引用的外部直链，下方资源已自动回退为站内精准检索跳转（search_redirect）。" : ""].filter(Boolean);

  return { eventId: event.id, fetchedAt: new Date().toISOString(), topicSummary, directResources: combinedResources, practiceChecklist, caveats: caveatParts.join(" ") || undefined, modelUsed: DEFAULT_GEMINI_MODEL, searchQueries: queries.length ? queries : undefined };
}
