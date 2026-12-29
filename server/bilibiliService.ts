import type { StudyEvent, StudySubject } from "../src/types/study.js";
import {
  callChatGptPlanResponses,
  getChatGptPlanStatus,
} from "./chatgptPlanService.js";
import { callGptChatCompletion } from "./gptBridgeService.js";
import {
  extractCourseTopicTerms,
  resolveSmartEduVideo,
  type SmartEduVideoResult,
} from "./smartEduService.js";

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

export interface BilibiliPickResult {
  bestVideo: BilibiliVideoCandidate;
  alternatives: BilibiliVideoCandidate[];
  smartEduVideo?: SmartEduVideoResult | null;
  reason: string;
  selectedBy: "gpt" | "reputation_rank";
  gptModel?: string;
  fetchedAt: string;
}

const REPUTED_CREATORS_BY_SUBJECT: Record<StudySubject, string[]> = {
  数学: ["一数", "李永乐老师", "宋浩老师官方", "小蓝本", "高中数学妙招", "赵礼显", "同济"],
  物理: ["黄夫人", "李永乐老师", "坤哥物理", "物理老K", "王羽物理", "夏梦迪"],
  化学: ["一化儿", "李政", "林森", "化学小王子", "高东辉", "钟啸"],
  地理: ["地理老师老丁", "地理小课堂", "刘勖雯", "包易正"],
  英语: ["英语兔", "陶然英语", "顾家北", "唐迟"],
  语文: ["董腾", "乘风语文", "语文山水"],
  政治: ["小马哥", "刘勖雯"],
  历史: ["刘勖雯", "历史老师"],
  综合: ["一数", "黄夫人", "一化儿", "李永乐老师", "英语兔"],
  其他: ["李永乐老师", "一数", "黄夫人"],
};

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

interface RawBiliSearchItem {
  bvid?: string;
  title?: string;
  description?: string;
  tag?: string;
  author?: string;
  play?: number | string;
  favorites?: number | string;
  duration?: string;
}

async function queryBilibiliVideos(keyword: string): Promise<RawBiliSearchItem[]> {
  const url =
    `https://api.bilibili.com/x/web-interface/search/type` +
    `?search_type=video&order=totalrank&page=1&pagesize=15&keyword=${encodeURIComponent(
      keyword
    )}`;

  const resp = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      Referer: "https://search.bilibili.com/",
      Cookie: "buvid3=studylaunch-infoc",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) return [];
  const json = (await resp.json().catch(() => null)) as {
    code?: number;
    data?: { result?: RawBiliSearchItem[] };
  } | null;

  if (!json || json.code !== 0 || !Array.isArray(json.data?.result)) {
    return [];
  }
  return json.data.result;
}

function matchReputedCreator(
  author: string,
  subject: StudySubject
): { matched: boolean; tag?: string } {
  const list = [
    ...(REPUTED_CREATORS_BY_SUBJECT[subject] || []),
    "一数",
    "黄夫人",
    "一化儿",
    "李永乐",
    "英语兔",
    "宋浩",
  ];
  for (const name of list) {
    if (author.includes(name) || name.includes(author)) {
      return { matched: true, tag: `口碑 UP 主 · ${name}` };
    }
  }
  return { matched: false };
}

/**
 * Strict topic-first relevance scorer.
 * Any video that fails to match at least one core topic keyword in its title/tags is rejected (-1).
 */
function scoreCandidate(
  item: BilibiliVideoCandidate,
  metaText: string,
  corePhrases: string[],
  keywords: string[],
  subject: StudySubject
): number {
  const title = item.title;
  const searchable = `${title} ${metaText}`;

  let topicScore = 0;
  for (const phrase of corePhrases) {
    if (title.includes(phrase)) {
      topicScore += 130;
    } else if (searchable.includes(phrase)) {
      topicScore += 70;
    }
  }

  let matchedKeywordCount = 0;
  for (const kw of keywords) {
    if (title.includes(kw)) {
      topicScore += 42;
      matchedKeywordCount += 1;
    } else if (searchable.includes(kw)) {
      topicScore += 18;
      matchedKeywordCount += 1;
    }
  }

  // HARD RELEVANCE GATE: reject off-topic videos even if from famous creators (fixes "超几何分布" bug!)
  if (topicScore === 0 || matchedKeywordCount === 0) {
    return -1;
  }

  let bonus = 0;
  if (subject !== "综合" && subject !== "其他" && searchable.includes(subject)) {
    bonus += 15;
  }
  if (title.includes("高一") || title.includes("必修一") || title.includes("必修第一册")) {
    bonus += 15;
  }
  // Creator reputation & play count ONLY break ties among topic-relevant videos
  if (item.isReputedCreator) bonus += 28;
  bonus += Math.min(18, Math.log10(Math.max(10, item.play)) * 3);
  bonus += Math.min(10, Math.log10(Math.max(10, item.favorites)) * 2);

  return topicScore + bonus;
}

export async function searchReputedBilibiliCandidates(
  event: StudyEvent
): Promise<BilibiliVideoCandidate[]> {
  const { corePhrases, keywords, cleanQueryPhrase } = extractCourseTopicTerms(event);
  const creators = REPUTED_CREATORS_BY_SUBJECT[event.subject] || [];
  const topCreator = creators[0] || "";

  const subjectPrefix =
    event.subject !== "综合" && event.subject !== "其他"
      ? `高中${event.subject}`
      : "高一";

  // Focused topic queries (no noisy Day labels or section numbers that dilute Bilibili search)
  const queries = [`${subjectPrefix} ${cleanQueryPhrase}`];
  if (topCreator) {
    queries.push(`${cleanQueryPhrase} ${topCreator}`);
  }
  if (corePhrases[0] && corePhrases[0] !== cleanQueryPhrase) {
    queries.push(`${subjectPrefix} ${corePhrases[0]}`);
  }

  const results = await Promise.all(
    queries.map((q) => queryBilibiliVideos(q).catch(() => []))
  );

  const scored: Array<{ candidate: BilibiliVideoCandidate; score: number }> = [];
  const seen = new Set<string>();

  for (const batch of results) {
    for (const raw of batch) {
      const bvid = typeof raw.bvid === "string" ? raw.bvid.trim() : "";
      if (!bvid || !/^BV[0-9A-Za-z]+$/.test(bvid) || seen.has(bvid)) continue;
      seen.add(bvid);

      const title = stripHtmlTags(raw.title || "");
      const author = (raw.author || "B站UP主").trim();
      const play = Number(raw.play || 0);
      const favorites = Number(raw.favorites || 0);
      const duration = typeof raw.duration === "string" ? raw.duration : "";
      const rep = matchReputedCreator(author, event.subject);

      const candidate: BilibiliVideoCandidate = {
        bvid,
        url: `https://www.bilibili.com/video/${bvid}`,
        title: title || cleanQueryPhrase,
        author,
        play: Number.isFinite(play) ? play : 0,
        favorites: Number.isFinite(favorites) ? favorites : 0,
        duration,
        isReputedCreator: rep.matched,
        ...(rep.tag ? { reputationTag: rep.tag } : {}),
      };

      const metaText = `${stripHtmlTags(raw.tag || "")} ${stripHtmlTags(raw.description || "")}`;
      const score = scoreCandidate(
        candidate,
        metaText,
        corePhrases,
        keywords,
        event.subject
      );

      if (score > 0) {
        scored.push({ candidate, score });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 8).map((s) => s.candidate);
}

/**
 * Pick the best topic-matched real Bilibili video AND resolve the direct SmartEdu playback URL in parallel.
 */
export async function pickBestBilibiliVideo(params: {
  event: StudyEvent;
  gptApiKey?: string;
  gptProvider?: "chatgpt-plan" | "openrouter" | "openai";
  gptBaseUrl?: string;
  gptModel?: string;
}): Promise<BilibiliPickResult> {
  const [candidates, smartEduVideo] = await Promise.all([
    searchReputedBilibiliCandidates(params.event),
    resolveSmartEduVideo(params.event),
  ]);

  if (candidates.length === 0) {
    throw new Error("未能从 Bilibili 检索到与本节主题强匹配的真实视频，请稍后重试。");
  }

  const candidateByBvid = new Map(candidates.map((c) => [c.bvid, c]));
  const planConnected = getChatGptPlanStatus().state === "connected";
  const effectiveKey = params.gptApiKey || process.env.OPENAI_API_KEY?.trim();

  if (planConnected || effectiveKey) {
    const prompt = [
      "你是中国高中学科选课专家。请从下面【已过滤的强相关真实 Bilibili 候选视频】中，选出 1 个与本节课程知识点最精准匹配、且 UP 主风评最好的首选视频。",
      "严格要求：1) 主题必须与当前教材章节完全一致，绝对不能选跑题视频；2) 在主题完全一致的前提下，优先口碑 UP 主（如一数、黄夫人、一化儿、李永乐、宋浩、英语兔等）与高播放收藏视频。",
      "",
      `课程标题：${params.event.title}`,
      `所属学科：${params.event.subject}`,
      `知识点：${params.event.description}`,
      "",
      "【真实候选视频列表（只能从以下 bvid 中选择，严禁编造）】",
      ...candidates.map(
        (c, i) =>
          `${i + 1}. bvid=${c.bvid} | UP主=${c.author}${
            c.isReputedCreator ? " [高口碑UP主]" : ""
          } | 播放=${c.play} | 收藏=${c.favorites} | 时长=${c.duration} | 标题=${c.title}`
      ),
      "",
      '请严格只返回一行 JSON：{"bestBvid":"BV...","reason":"一句话说明为何该视频精准对应本节且口碑好"}',
    ].join("\n");

    try {
      const gptResp = planConnected
        ? await callChatGptPlanResponses({
            messages: [{ role: "user", content: prompt }],
            model: params.gptModel,
          })
        : await callGptChatCompletion({
            messages: [{ role: "user", content: prompt }],
            apiKey: effectiveKey!,
            provider: params.gptProvider === "openrouter" ? "openrouter" : "openai",
            baseUrl: params.gptBaseUrl || process.env.OPENAI_BASE_URL,
            model: params.gptModel,
          });

      const match = gptResp.reply.match(/\{[\s\S]*?\}/);
      if (match) {
        const parsed = JSON.parse(match[0]) as {
          bestBvid?: string;
          reason?: string;
        };
        const chosen = parsed.bestBvid ? candidateByBvid.get(parsed.bestBvid) : undefined;
        if (chosen) {
          return {
            bestVideo: chosen,
            alternatives: candidates.filter((c) => c.bvid !== chosen.bvid).slice(0, 3),
            smartEduVideo,
            reason:
              parsed.reason?.trim() ||
              `GPT 已从强相关 B 站候选中优选口碑 UP 主「${chosen.author}」的本节精讲视频。`,
            selectedBy: "gpt",
            gptModel: gptResp.model,
            fetchedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // Fallback to topic+reputation ranking
    }
  }

  const best = candidates[0];
  return {
    bestVideo: best,
    alternatives: candidates.slice(1, 4),
    smartEduVideo,
    reason: best.isReputedCreator
      ? `已按主题强相关 + 口碑 UP 主优先策略直接匹配「${best.author}」的本节真实 B 站视频（播放 ${best.play.toLocaleString()}）。`
      : `已按主题强相关 + 播放量直接匹配「${best.author}」的本节真实 B 站视频（连接 ChatGPT 套餐后将由 GPT 进一步优选）。`,
    selectedBy: "reputation_rank",
    fetchedAt: new Date().toISOString(),
  };
}
