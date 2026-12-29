import type { StudyEvent, StudySubject } from "../src/types/study.js";

export interface SmartEduVideoResult {
  activityId: string;
  title: string;
  materialTitle: string;
  url: string;
}

interface RawMaterial {
  id?: string;
  title?: string;
}

interface RawLessonItem {
  id?: string;
  title?: string;
  resource_type_code?: string;
}

const DATA_VERSION_URL =
  "https://s-file-1.ykt.cbern.com.cn/zxx/ndrs/national_lesson/teachingmaterials/version/data_version.json";

const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

let materialsCache: { list: RawMaterial[]; fetchedAt: number } | null = null;
const lessonListCache = new Map<
  string,
  { list: RawLessonItem[]; fetchedAt: number }
>();

/**
 * Extract meaningful Chinese/English topic phrases & 2+ char keywords from a course event.
 */
export function extractCourseTopicTerms(event: StudyEvent): {
  corePhrases: string[];
  keywords: string[];
  cleanQueryPhrase: string;
} {
  const withoutPrefix = event.title
    .replace(/^\[?Day\s*\d+[^\]]*\]?\s*/gi, "")
    .replace(/^[📘🧪🗺️⚡🔤📜📖✍️🎯🟢⏰☕🍱🍵🏃🌙🚀]+\s*/u, "")
    .replace(/(?:晚间练习|晚间强化|习题巩固|消化日复盘|寒假冲刺)[：:\s]*/g, "")
    .trim();

  // Strip book/section boilerplate like "数学必修一 3.1" or "英语必修一"
  const topicOnly = withoutPrefix
    .replace(
      /(?:高中)?(?:数学|化学|物理|地理|英语|语文|政治|历史)(?:中外历史纲要)?(?:必修(?:第一册|第二册|一|二|三|上|下)|选择性必修(?:一|二|三))?/g,
      " "
    )
    .replace(/第?\d+(?:\.\d+)?(?:\s*[-–~]\s*\d+(?:\.\d+)?)?[课节单元章]?/g, " ")
    .replace(/[（()）【】《》：:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const rawSegments = topicOnly
    .split(/[&/、，,；;与和及\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  const keywords = new Set<string>();
  const corePhrases: string[] = [];

  for (const seg of rawSegments) {
    corePhrases.push(seg);
    keywords.add(seg);
    // Split 4+ char Chinese compounds into overlapping 2-char sub-terms for recall (e.g. "函数概念" -> "函数", "概念")
    if (/^[\u4e00-\u9fa5]{4,}$/.test(seg)) {
      for (let i = 0; i <= seg.length - 2; i += 2) {
        keywords.add(seg.slice(i, i + 2));
      }
      keywords.add(seg.slice(0, 2));
      keywords.add(seg.slice(-2));
    }
  }

  // Also extract high-signal terms from description (first 3 phrases)
  const descTerms = event.description
    .replace(/[（()）【】《》：:]/g, " ")
    .split(/[；;。、，,\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^[\u4e00-\u9fa5A-Za-z0-9]{2,8}$/.test(s))
    .slice(0, 4);
  for (const dt of descTerms) {
    keywords.add(dt);
  }

  const cleanQueryPhrase =
    corePhrases.slice(0, 2).join(" ") || topicOnly || withoutPrefix;

  return {
    corePhrases,
    keywords: Array.from(keywords).filter((k) => k.length >= 2),
    cleanQueryPhrase,
  };
}

async function getAllMaterials(): Promise<RawMaterial[]> {
  if (materialsCache && Date.now() - materialsCache.fetchedAt < CACHE_TTL_MS) {
    return materialsCache.list;
  }
  const verResp = await fetch(DATA_VERSION_URL, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!verResp.ok) return [];
  const ver = (await verResp.json()) as { urls?: string[] };
  const urls = Array.isArray(ver.urls) ? ver.urls : [];

  const batches = await Promise.all(
    urls.map((u) =>
      fetch(u, { signal: AbortSignal.timeout(10_000) })
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => [])
    )
  );
  const list: RawMaterial[] = [];
  for (const batch of batches) {
    if (Array.isArray(batch)) list.push(...(batch as RawMaterial[]));
  }
  if (list.length > 0) {
    materialsCache = { list, fetchedAt: Date.now() };
  }
  return list;
}

function inferSubjectForSmartEdu(event: StudyEvent): StudySubject {
  if (event.subject !== "综合" && event.subject !== "其他") return event.subject;
  const t = event.title;
  if (t.includes("数学") || t.includes("函数") || t.includes("三角")) return "数学";
  if (t.includes("化学") || t.includes("离子") || t.includes("氧化")) return "化学";
  if (t.includes("物理") || t.includes("牛顿") || t.includes("运动")) return "物理";
  if (t.includes("地理") || t.includes("大气") || t.includes("地貌")) return "地理";
  if (t.includes("英语") || /Unit|U\d/i.test(t)) return "英语";
  if (t.includes("语文") || t.includes("劝学") || t.includes("赤壁赋")) return "语文";
  if (t.includes("政治")) return "政治";
  if (t.includes("历史")) return "历史";
  return "数学";
}

function findMatchingMaterials(
  materials: RawMaterial[],
  subject: StudySubject
): RawMaterial[] {
  const subjectNameMap: Record<StudySubject, string[]> = {
    数学: ["数学"],
    化学: ["化学"],
    物理: ["物理"],
    地理: ["地理"],
    英语: ["英语"],
    语文: ["语文"],
    政治: ["思想政治", "政治"],
    历史: ["历史"],
    综合: ["数学"],
    其他: ["数学"],
  };
  const names = subjectNameMap[subject] || ["数学"];

  const hsMaterials = materials.filter((m) => {
    const title = m.title || "";
    if (!title.includes("高中")) return false;
    if (title.includes("选择性必修")) return false;
    if (!names.some((n) => title.includes(n))) return false;
    return (
      title.includes("必修") ||
      title.includes("第一册") ||
      title.includes("上册") ||
      title.includes("必修1")
    );
  });

  // Prefer 人教A版 / 人教版 / 统编版 第一册 / 上册
  return hsMaterials.sort((a, b) => {
    const score = (t: string) => {
      let s = 0;
      if (t.includes("人教A")) s += 30;
      else if (t.includes("人教") || t.includes("统编")) s += 25;
      if (t.includes("第一册") || t.includes("上册") || t.includes("必修1") || t.includes("必修一"))
        s += 20;
      return s;
    };
    return score(b.title || "") - score(a.title || "");
  });
}

async function getLessonsForMaterial(materialId: string): Promise<RawLessonItem[]> {
  const cached = lessonListCache.get(materialId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.list;
  }
  const url = `https://s-file-1.ykt.cbern.com.cn/zxx/ndrs/national_lesson/teachingmaterials/${materialId}/resources/part_100.json`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!resp.ok) return [];
  const data = (await resp.json().catch(() => [])) as RawLessonItem[];
  const list = Array.isArray(data) ? data : [];
  lessonListCache.set(materialId, { list, fetchedAt: Date.now() });
  return list;
}

/**
 * Resolve a real, directly playable National Smart Education Platform video URL
 * (`https://basic.smartedu.cn/syncClassroom/classActivity?activityId=...`) for a course event.
 */
export async function resolveSmartEduVideo(
  event: StudyEvent
): Promise<SmartEduVideoResult | null> {
  if (event.category === "routine" || event.category === "special") return null;

  try {
    const materials = await getAllMaterials();
    if (materials.length === 0) return null;

    const subject = inferSubjectForSmartEdu(event);
    const candidateMaterials = findMatchingMaterials(materials, subject).slice(0, 3);
    if (candidateMaterials.length === 0) return null;

    const { corePhrases, keywords } = extractCourseTopicTerms(event);
    if (keywords.length === 0) return null;

    let best: { item: RawLessonItem; materialTitle: string; score: number } | null = null;

    for (const mat of candidateMaterials) {
      if (!mat.id) continue;
      const lessons = await getLessonsForMaterial(mat.id);
      for (const lesson of lessons) {
        const title = (lesson.title || "").trim();
        if (!lesson.id || !title) continue;

        let score = 0;
        for (const phrase of corePhrases) {
          if (title.includes(phrase)) score += 100;
        }
        for (const kw of keywords) {
          if (title.includes(kw)) score += 28;
        }
        // Prefer concise core lesson titles over supplementary "阅读与思考" / "复习" items
        if (score > 0 && title.length <= 14) score += 12;
        if (
          title.includes("阅读与思考") ||
          title.includes("探究与发现") ||
          title.includes("文献阅读") ||
          title.includes("章末")
        ) {
          score -= 45;
        }

        if (score > 0 && (!best || score > best.score)) {
          best = { item: lesson, materialTitle: mat.title || "高中必修", score };
        }
      }
      if (best && best.score >= 80) break;
    }

    if (!best || !best.item.id || !best.item.title) return null;

    return {
      activityId: best.item.id,
      title: best.item.title,
      materialTitle: best.materialTitle,
      url: `https://basic.smartedu.cn/syncClassroom/classActivity?activityId=${best.item.id}`,
    };
  } catch {
    return null;
  }
}
