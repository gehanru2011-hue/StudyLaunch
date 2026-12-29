import type { StudyEvent } from "../src/types/study.js";

type SubjectName = StudyEvent["subject"];

export interface AiScheduleRequest {
  textbookEdition: string; // e.g. "人教A版" | "人教B版" | "苏教版" | "北师大版"
  grade: string;           // e.g. "高一" | "高二" | "高三" | "初三"
  subjects: SubjectName[];
  startDate: string;       // "YYYY-MM-DD"
  endDate: string;         // "YYYY-MM-DD"
  dailyStartTime: string;  // "08:00"
  dailyEndTime: string;    // "21:30"
  lunchStartTime?: string; // "12:00"
  lunchEndTime?: string;   // "13:45"
  digestEveryDays?: number;// e.g. 3
  customGoal?: string;
}

const SYLLABUS_BANK: Record<string, Record<string, string[]>> = {
  "人教A版": {
    数学: [
      "必修一 1.1-1.3 集合的概念与基本运算",
      "必修一 1.4-1.5 充分必要条件与全称量词",
      "必修一 2.1-2.2 基本不等式与一元二次不等式",
      "必修一 3.1 函数的概念及其表示",
      "必修一 3.2 函数的基本性质（单调性与奇偶性）",
      "必修一 3.3 幂函数与函数应用",
      "必修一 4.1-4.2 指数与指数函数",
      "必修一 4.3-4.4 对数与对数函数",
      "必修一 5.1-5.3 任意角、弧度制与诱导公式",
      "必修一 5.4 三角函数的图象与性质",
    ],
    物理: [
      "必修一 1.1-1.3 质点、参考系与运动描述",
      "必修一 2.1-2.3 匀变速直线运动规律与推论",
      "必修一 2.4 自由落体运动与追及相遇",
      "必修一 3.1-3.2 重力、弹力与摩擦力",
      "必修一 3.3-3.4 力的合成与分解、共点力平衡",
      "必修一 4.1-4.3 牛顿运动定律与超重失重",
      "必修一 4.4-4.6 动力学两类基本问题与连接体",
    ],
    化学: [
      "必修一 1.1-1.2 物质的分类、转化与离子反应",
      "必修一 1.3 氧化还原反应与配平",
      "必修一 2.1 钠及其重要化合物",
      "必修一 2.2 氯及其重要化合物",
      "必修一 2.3 物质的量与气体摩尔体积",
      "必修一 3.1 铁及其化合物（铁三角转化）",
      "必修一 4.1-4.2 原子结构与元素周期律",
    ],
    英语: [
      "高考核心词汇与长难句主干拆分",
      "阅读理解细节题与推理判断题精练",
      "完形填空上下文逻辑与高频词辨析",
      "语法填空非谓语动词与定语从句专题",
      "读后续写情感描写与高分句型模板",
    ],
    语文: [
      "必修上 现代文阅读信息筛选与论证分析",
      "必修上 文言文高频实词、虚词与断句",
      "必修上 古诗词意象、手法与情感鉴赏",
      "议论文审题立意与分论点结构训练",
    ],
    地理: [
      "必修一 地球的宇宙环境与圈层结构",
      "必修一 大气的受热过程与热力环流",
      "必修一 水循环与海水性质运动",
      "必修一 常见地貌类型与植被土壤",
    ],
  },
  "人教B版": {
    数学: [
      "必修一 1.1-1.2 集合与常用逻辑用语",
      "必修一 2.1-2.2 等式、不等式与均值不等式",
      "必修一 3.1 函数的概念、表示与单调性",
      "必修一 3.2 函数的奇偶性与零点",
      "必修二 4.1-4.2 指数函数与对数函数",
      "必修二 5.1-5.3 统计与概率基础",
    ],
  },
  "苏教版": {
    数学: [
      "必修一 第1章 集合与逻辑用语",
      "必修一 第3章 不等式与基本不等式",
      "必修一 第4章 指数与对数运算",
      "必修一 第5章 函数概念与基本性质",
      "必修一 第6章 幂函数、指数函数与对数函数",
      "必修一 第7章 三角函数图象与性质",
    ],
  },
  "北师大版": {
    数学: [
      "必修一 第一章 预备知识（集合、逻辑与不等式）",
      "必修一 第二章 函数概念、单调性与奇偶性",
      "必修一 第三章 指数运算与指数函数",
      "必修一 第四章 对数运算与对数函数",
      "必修一 第五章 函数应用（二分法与建模）",
    ],
  },
};

function parseTimeToMin(hhmm: string, fallback: number): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return fallback;
  return Number(m[1]) * 60 + Number(m[2]);
}

function minToHhMm(min: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function listDatesBetween(startDate: string, endDate: string): string[] {
  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [startDate || "2026-12-29"];
  }
  const dates: string[] = [];
  const cur = new Date(start);
  while (cur <= end && dates.length < 31) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

export function buildScheduleGeneratorPrompt(req: AiScheduleRequest): string {
  const subjectsStr = (req.subjects.length ? req.subjects : ["数学", "物理", "化学"]).join("、");
  const digestN = Math.max(2, Math.min(7, req.digestEveryDays || 3));
  return [
    `请你担任国内顶尖高中学习规划专家，严格按以下参数为我生成可直接导入 StudyLaunch 的 JSON 课表：`,
    ``,
    `【学习参数】`,
    `- 教材版本：${req.textbookEdition}`,
    `- 年级阶段：${req.grade}`,
    `- 涵盖学科：${subjectsStr}`,
    `- 日期范围：${req.startDate} 至 ${req.endDate}（时区：Asia/Shanghai）`,
    `- 每日学习起止时间：${req.dailyStartTime} — ${req.dailyEndTime}`,
    `- 午休时段：${req.lunchStartTime || "12:00"} — ${req.lunchEndTime || "13:45"}`,
    `- 消化复盘机制：每 ${digestN} 天安排 1 个「消化复盘日」，用于 SM-2 间隔重复与错题清算`,
    req.customGoal ? `- 特别目标/薄弱点：${req.customGoal}` : "",
    ``,
    `【排课硬性要求】`,
    `1. 每节学科课 75-90 分钟，课间插入 15-20 分钟休息（category 设为 "routine"），严禁超时或时间重叠；`,
    `2. 课程标题必须精确到「${req.textbookEdition}」真实教材章节号与核心知识点名称，方便自动检索 B 站与国家中小学智慧教育平台视频；`,
    `3. 仅输出合法 JSON（不要 markdown 代码块以外的多余解释），格式严格遵循：`,
    `{ "events": [{ "id": "ai-d1-1", "dayLabel": "Day 1", "date": "${req.startDate}", "startTime": "${req.dailyStartTime}", "endTime": "09:30", "title": "${req.textbookEdition} 数学必修一 3.1 函数概念与表示", "description": "核心知识点与课后练习要求", "category": "study", "subject": "数学", "completed": false }] }`,
    `其中 category 仅允许："study" | "practice" | "review" | "routine" | "special"。`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function generateLocalTextbookSchedule(req: AiScheduleRequest): StudyEvent[] {
  const dates = listDatesBetween(req.startDate, req.endDate);
  const subjects: SubjectName[] =
    req.subjects && req.subjects.length > 0 ? req.subjects : ["数学", "物理", "化学"];
  const startMin = parseTimeToMin(req.dailyStartTime, 8 * 60);
  const endMin = parseTimeToMin(req.dailyEndTime, 21 * 60 + 30);
  const lunchStart = parseTimeToMin(req.lunchStartTime || "12:00", 12 * 60);
  const lunchEnd = parseTimeToMin(req.lunchEndTime || "13:45", 13 * 60 + 45);
  const digestEvery = Math.max(2, Math.min(7, req.digestEveryDays || 3));

  const editionBank = SYLLABUS_BANK[req.textbookEdition] || SYLLABUS_BANK["人教A版"];
  const fallbackBank = SYLLABUS_BANK["人教A版"];
  const subjectCursor: Record<string, number> = {};

  const events: StudyEvent[] = [];

  dates.forEach((date, dayIdx) => {
    const dayNum = dayIdx + 1;
    const isDigestDay = dayNum % digestEvery === 0;
    const dayLabel = isDigestDay ? `Day ${dayNum} 消化日` : `Day ${dayNum}`;

    let cursor = startMin;
    let slotSeq = 1;
    let addedLunch = false;

    while (cursor + 60 <= endMin && slotSeq <= 8) {
      // Insert lunch break when reaching lunch window
      if (!addedLunch && cursor >= lunchStart - 15 && cursor < lunchEnd) {
        events.push({
          id: `gen-${date}-lunch`,
          dayLabel,
          date,
          startTime: minToHhMm(Math.max(cursor, lunchStart)),
          endTime: minToHhMm(lunchEnd),
          title: "🍱 午餐与午休恢复",
          description: "保证充足午休，为下午高强度学习蓄能。",
          category: "routine",
          subject: "其他",
          completed: false,
        });
        cursor = lunchEnd;
        addedLunch = true;
        continue;
      }

      const blockDuration = Math.min(90, endMin - cursor);
      if (blockDuration < 50) break;

      const slotEnd = cursor + blockDuration;
      const isEveningSlot = cursor >= 18 * 60 + 30;

      if (isDigestDay) {
        const title =
          slotSeq === 1
            ? `🟢 ${dayLabel}：SM-2 错题与未完成清单清算`
            : slotSeq === 2
            ? `✍️ ${req.textbookEdition} 阶段综合套卷限时训练`
            : `🎯 ${dayLabel}：薄弱章节知识导图与复盘`;
        events.push({
          id: `gen-${date}-${slotSeq}`,
          dayLabel,
          date,
          startTime: minToHhMm(cursor),
          endTime: minToHhMm(slotEnd),
          title,
          description:
            "系统将自动汇总此前取消打卡、未勾选自测清单及到期的 SM-2 复习项，请逐项完成自测与记忆评分。",
          category: slotSeq === 2 ? "practice" : "review",
          subject: "综合",
          completed: false,
        });
      } else {
        const subj = subjects[(dayIdx * 3 + slotSeq - 1) % subjects.length];
        const chapters = editionBank[subj] || fallbackBank[subj] || [
          `${req.grade}${subj}核心考点专题 ${slotSeq}`,
        ];
        const cIdx = subjectCursor[subj] || 0;
        const chapter = chapters[cIdx % chapters.length];
        subjectCursor[subj] = cIdx + 1;

        events.push({
          id: `gen-${date}-${slotSeq}`,
          dayLabel,
          date,
          startTime: minToHhMm(cursor),
          endTime: minToHhMm(slotEnd),
          title: isEveningSlot
            ? `🎯 晚间强化：${req.textbookEdition} ${subj} · ${chapter}`
            : `${req.textbookEdition} ${subj} ${chapter}`,
          description: `依据 ${req.textbookEdition}（${req.grade}）考纲精学「${chapter}」，先看直达精讲视频，再完成 3 项自测打卡。${
            req.customGoal ? ` 重点目标：${req.customGoal}` : ""
          }`,
          category: isEveningSlot ? "practice" : "study",
          subject: subj,
          completed: false,
        });
      }

      slotSeq += 1;
      cursor = slotEnd;

      // Add a short 15m break if more time remains before lunch/end
      if (cursor + 75 <= endMin && !(cursor >= lunchStart - 15 && cursor < lunchEnd)) {
        events.push({
          id: `gen-${date}-brk-${slotSeq}`,
          dayLabel,
          date,
          startTime: minToHhMm(cursor),
          endTime: minToHhMm(cursor + 15),
          title: "☕ 课间休息与护眼放松",
          description: "起身活动并整理上一节笔记。",
          category: "routine",
          subject: "其他",
          completed: false,
        });
        cursor += 15;
      }
    }
  });

  return events;
}

export async function generateScheduleWithOptionalAi(
  req: AiScheduleRequest,
  options?: { openaiApiKey?: string; baseUrl?: string; model?: string }
): Promise<{ events: StudyEvent[]; prompt: string; generatedBy: "ai" | "local-engine" }> {
  const prompt = buildScheduleGeneratorPrompt(req);
  const apiKey = options?.openaiApiKey || process.env.OPENAI_API_KEY || "";

  if (apiKey) {
    try {
      const baseUrl = (options?.baseUrl || "https://api.openai.com/v1").replace(/\/+$/, "");
      const model = options?.model || "gpt-4o-mini";
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                "你是精确的 JSON 课表生成器。只返回包含 events 数组的合法 JSON，不要输出任何额外说明。",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const raw = data.choices?.[0]?.message?.content || "";
        const parsed = JSON.parse(raw) as { events?: StudyEvent[] };
        if (Array.isArray(parsed.events) && parsed.events.length > 0) {
          const sanitized = parsed.events
            .filter((e) => e && e.date && e.startTime && e.endTime && e.title)
            .map((e, i) => ({
              id: e.id || `ai-${e.date}-${i + 1}`,
              dayLabel: e.dayLabel,
              date: String(e.date),
              startTime: String(e.startTime),
              endTime: String(e.endTime),
              title: String(e.title),
              description: String(e.description || ""),
              category: (["study", "practice", "review", "routine", "special"].includes(
                e.category
              )
                ? e.category
                : "study") as StudyEvent["category"],
              subject: (e.subject || "综合") as SubjectName,
              completed: false,
            }));
          if (sanitized.length > 0) {
            return { events: sanitized, prompt, generatedBy: "ai" };
          }
        }
      }
    } catch {
      // Fall back to deterministic local textbook engine
    }
  }

  return {
    events: generateLocalTextbookSchedule(req),
    prompt,
    generatedBy: "local-engine",
  };
}
