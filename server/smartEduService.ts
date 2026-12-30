import type { StudyEvent, StudySubject } from "../src/types/study.js";

export interface SmartEduVideoResult { activityId: string; title: string; materialTitle: string; url: string; }
interface RawMaterial { id?: string; title?: string; }
interface RawLessonItem { id?: string; title?: string; }

const DATA_VERSION_URL = "https://s-file-1.ykt.cbern.com.cn/zxx/ndrs/national_lesson/teachingmaterials/version/data_version.json";
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
let materialsCache: { list: RawMaterial[]; fetchedAt: number } | null = null;
const lessonListCache = new Map<string, { list: RawLessonItem[]; fetchedAt: number }>();

export function extractCourseTopicTerms(event: StudyEvent): { corePhrases: string[]; keywords: string[]; cleanQueryPhrase: string } {
  const withoutPrefix = event.title
    .replace(/^\[?Day\s*\d+[^\]]*\]?\s*/gi, "")
    .replace(/^[📘🧪🗺️⚡🔤📜📖✍️🎯🟢⏰☕🍱🍵🏃🌙🚀]+\s*/u, "")
    .replace(/(?:晚间练习|晚间强化|习题巩固|消化日复盘|寒假冲刺)[：:\s]*/g, "")
    .trim();

  const topicOnly = withoutPrefix
    .replace(/(?:高中)?(?:数学|化学|物理|地理|英语|语文|政治|历史)(?:中外历史纲要)?(?:必修(?:第一册|第二册|一|二|三|上|下)|选择性必修(?:一|二|三))?/g, " ")
    .replace(/第?\d+(?:\.\d+)?(?:\s*[-–~]\s*\d+(?:\.\d+)?)?[课节单元章]?/g, " ")
    .replace(/[（()）【】《》：:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const keywords = new Set<string>();
  const corePhrases: string[] = [];
  for (const seg of topicOnly.split(/[&/、，,；;与和及\s]+/).map((s) => s.trim()).filter((s) => s.length >= 2)) {
    corePhrases.push(seg);
    keywords.add(seg);
    if (/^[\u4e00-\u9fa5]{4,}$/.test(seg)) {
      for (let i = 0; i <= seg.length - 2; i += 2) keywords.add(seg.slice(i, i + 2));
      keywords.add(seg.slice(0, 2));
      keywords.add(seg.slice(-2));
    }
  }
  for (const dt of event.description.replace(/[（()）【】《》：:]/g, " ").split(/[；;。、，,\s]+/).map((s) => s.trim()).filter((s) => /^[\u4e00-\u9fa5A-Za-z0-9]{2,8}$/.test(s)).slice(0, 4)) {
    keywords.add(dt);
  }
  return { corePhrases, keywords: Array.from(keywords).filter((k) => k.length >= 2), cleanQueryPhrase: corePhrases.slice(0, 2).join(" ") || topicOnly || withoutPrefix };
}

async function getAllMaterials(): Promise<RawMaterial[]> {
  if (materialsCache && Date.now() - materialsCache.fetchedAt < CACHE_TTL_MS) return materialsCache.list;
  const verResp = await fetch(DATA_VERSION_URL, { signal: AbortSignal.timeout(10_000) });
  if (!verResp.ok) return [];
  const ver = (await verResp.json()) as { urls?: string[] };
  const batches = await Promise.all((Array.isArray(ver.urls) ? ver.urls : []).map((u) => fetch(u, { signal: AbortSignal.timeout(10_000) }).then((r) => (r.ok ? r.json() : [])).catch(() => [])));
  const list = batches.flatMap((b) => (Array.isArray(b) ? (b as RawMaterial[]) : []));
  if (list.length) materialsCache = { list, fetchedAt: Date.now() };
  return list;
}

function inferSubjectForSmartEdu(event: StudyEvent): StudySubject {
  if (event.subject !== "综合" && event.subject !== "其他") return event.subject;
  const t = event.title;
  if (/数学|函数|三角/.test(t)) return "数学";
  if (/化学|离子|氧化/.test(t)) return "化学";
  if (/物理|牛顿|运动/.test(t)) return "物理";
  if (/地理|大气|地貌/.test(t)) return "地理";
  if (/英语|Unit|U\d/i.test(t)) return "英语";
  if (/语文|劝学|赤壁赋/.test(t)) return "语文";
  if (t.includes("政治")) return "政治";
  if (t.includes("历史")) return "历史";
  return "数学";
}

const SUBJECT_NAMES: Record<StudySubject, string[]> = { 数学: ["数学"], 化学: ["化学"], 物理: ["物理"], 地理: ["地理"], 英语: ["英语"], 语文: ["语文"], 政治: ["思想政治", "政治"], 历史: ["历史"], 综合: ["数学"], 其他: ["数学"] };

function findMatchingMaterials(materials: RawMaterial[], subject: StudySubject): RawMaterial[] {
  const names = SUBJECT_NAMES[subject] || ["数学"];
  const score = (t: string) => (t.includes("人教A") ? 30 : /人教|统编/.test(t) ? 25 : 0) + (/第一册|上册|必修1|必修一/.test(t) ? 20 : 0);
  return materials
    .filter((m) => {
      const t = m.title || "";
      return t.includes("高中") && !t.includes("选择性必修") && names.some((n) => t.includes(n)) && /必修|第一册|上册|必修1/.test(t);
    })
    .sort((a, b) => score(b.title || "") - score(a.title || ""));
}

async function getLessonsForMaterial(materialId: string): Promise<RawLessonItem[]> {
  const cached = lessonListCache.get(materialId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.list;
  const resp = await fetch(`https://s-file-1.ykt.cbern.com.cn/zxx/ndrs/national_lesson/teachingmaterials/${materialId}/resources/part_100.json`, { signal: AbortSignal.timeout(10_000) });
  const list = resp.ok ? ((await resp.json().catch(() => [])) as RawLessonItem[]) : [];
  const safe = Array.isArray(list) ? list : [];
  lessonListCache.set(materialId, { list: safe, fetchedAt: Date.now() });
  return safe;
}

export async function resolveSmartEduVideo(event: StudyEvent): Promise<SmartEduVideoResult | null> {
  if (event.category === "routine" || event.category === "special") return null;
  try {
    const materials = await getAllMaterials();
    const candidates = findMatchingMaterials(materials, inferSubjectForSmartEdu(event)).slice(0, 3);
    const { corePhrases, keywords } = extractCourseTopicTerms(event);
    if (!candidates.length || !keywords.length) return null;

    let best: { item: RawLessonItem; materialTitle: string; score: number } | null = null;
    for (const mat of candidates) {
      if (!mat.id) continue;
      for (const lesson of await getLessonsForMaterial(mat.id)) {
        const title = (lesson.title || "").trim();
        if (!lesson.id || !title) continue;
        let score = corePhrases.reduce((s, p) => s + (title.includes(p) ? 100 : 0), 0) + keywords.reduce((s, k) => s + (title.includes(k) ? 28 : 0), 0);
        if (score > 0 && title.length <= 14) score += 12;
        if (/阅读与思考|探究与发现|文献阅读|章末/.test(title)) score -= 45;
        if (score > 0 && (!best || score > best.score)) best = { item: lesson, materialTitle: mat.title || "高中必修", score };
      }
      if (best && best.score >= 80) break;
    }
    return best?.item.id && best.item.title
      ? { activityId: best.item.id, title: best.item.title, materialTitle: best.materialTitle, url: `https://basic.smartedu.cn/syncClassroom/classActivity?activityId=${best.item.id}` }
      : null;
  } catch { return null; }
}
