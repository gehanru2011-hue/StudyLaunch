import { callChatGptPlanResponses, getChatGptPlanStatus } from "./chatgptPlanService.js";
import { callGptChatCompletion } from "./gptBridgeService.js";

export interface LearnerProfileContext {
  studentName?: string;
  masteredItems?: string[];
  unmasteredItems?: string[];
  pastDoubts?: string[];
  personalNotes?: string[];
  pastReportSummary?: string;
}

export interface AiRouteFields {
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  chatGptModel?: string;
  fallbackProvider?: string;
  fallbackBaseUrl?: string;
  fallbackModel?: string;
}

export interface GeneratedQuizQuestion {
  id: string;
  knowledgePoint: string;
  stem: string;
  hint: string;
  answer: string;
  detailedSolution: string;
}

export interface GenerateQuizInput extends AiRouteFields {
  courseTitle: string;
  subject: string;
  description?: string;
  topicSummary?: string;
  difficulty: "基础巩固" | "同步提升" | "压轴冲刺";
  questionCount: number;
  focusNote?: string;
  learnerProfile?: LearnerProfileContext;
}

export interface GenerateQuizResult {
  quizTitle: string;
  difficulty: string;
  source: "chatgpt-plan" | "openai-compatible" | "local-fallback";
  modelUsed: string;
  questions: GeneratedQuizQuestion[];
  generatedAt: string;
}

export interface LessonNoteItem {
  id: string;
  kind: "note" | "doubt";
  text: string;
  imageDataUrl?: string;
  createdAt: string;
}

export interface GenerateLessonReportInput extends AiRouteFields {
  courseTitle: string;
  subject: string;
  description?: string;
  topicSummary?: string;
  checklistCompleted?: string[];
  checklistPending?: string[];
  notes: LessonNoteItem[];
}

export interface GeneratedLessonReport {
  title: string;
  markdown: string;
  modelUsed: string;
  source: "chatgpt-plan" | "openai-compatible";
  generatedAt: string;
}

export interface ExplainDoubtInput extends AiRouteFields {
  courseTitle: string;
  subject: string;
  description?: string;
  topicSummary?: string;
  doubtText: string;
  imageDataUrl?: string;
  learnerProfile?: LearnerProfileContext;
}

export interface ExplainDoubtResult {
  explanation: string;
  modelUsed: string;
  source: "chatgpt-plan" | "openai-compatible";
  explainedAt: string;
}

function formatListSection(title: string, tag: string, items?: string[]): string {
  if (!items?.length) return "";
  return `${title}\n${items.slice(0, 8).map((v, i) => `  ${i + 1}. [${tag}] ${v}`).join("\n")}`;
}

export function formatLearnerProfileBlock(profile?: LearnerProfileContext): string {
  if (!profile) return "";
  const sections = [
    profile.studentName?.trim() ? `- 学生档案：${profile.studentName.trim()}` : "",
    formatListSection("【标注·用户曾经有疑问的点（高优先级突破，讲解/出题时务必关联并彻底扫清这些历史卡点）】", "曾有疑问", profile.pastDoubts),
    formatListSection("【标注·用户尚未掌握的自测薄弱项（重点强化与针对性拆解）】", "待掌握", profile.unmasteredItems),
    formatListSection("【标注·用户已经掌握的点（无需从零啰嗦，可直接作为类比迁移的跳板）】", "已掌握", profile.masteredItems),
    formatListSection("【标注·用户亲手记录的课堂笔记（尊重其个人理解习惯，讲解时可自然呼应）】", "个人笔记", profile.personalNotes),
    profile.pastReportSummary?.trim() ? `【标注·本节/近期学习报告摘要】\n  ${profile.pastReportSummary.trim().slice(0, 320)}` : "",
  ].filter(Boolean);
  return sections.length ? `=== StudyLaunch 个性化学习档案（系统自动标注）===\n${sections.join("\n")}` : "";
}

async function runSmartAiCompletion(
  opts: AiRouteFields & { temperature?: number; systemPrompt: string; userPrompt: string; imageDataUrls?: string[]; emptyChannelError: string }
): Promise<{ reply: string; modelUsed: string; source: "chatgpt-plan" | "openai-compatible" }> {
  const planConnected = getChatGptPlanStatus().state === "connected";
  const resolvedKey = opts.apiKey?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
  const isExplicitApi = Boolean(opts.provider && opts.provider !== "chatgpt-plan" && opts.provider !== "auto");
  const apiProvider = isExplicitApi ? opts.provider! : opts.fallbackProvider && opts.fallbackProvider !== "chatgpt-plan" ? opts.fallbackProvider : "openai";
  const apiBaseUrl = (isExplicitApi ? opts.baseUrl : undefined) || opts.fallbackBaseUrl || opts.baseUrl || process.env.OPENAI_BASE_URL;
  const apiModel = (isExplicitApi ? opts.model : undefined) || opts.fallbackModel || (opts.provider !== "chatgpt-plan" ? opts.model : undefined);
  const hasApiProvider = Boolean(resolvedKey || apiProvider === "ollama" || (apiBaseUrl || "").includes("11434"));

  const tryPlan = async () => {
    const { reply, model } = await callChatGptPlanResponses({
      messages: [{ role: "system", content: opts.systemPrompt }, { role: "user", content: opts.userPrompt }],
      model: opts.chatGptModel || (opts.provider === "chatgpt-plan" ? opts.model : undefined),
    });
    return { reply: reply.trim(), modelUsed: model, source: "chatgpt-plan" as const };
  };

  const tryApi = async () => {
    const res = await callGptChatCompletion({
      provider: apiProvider,
      baseUrl: apiBaseUrl,
      model: apiModel,
      apiKey: resolvedKey,
      temperature: opts.temperature ?? 0.4,
      messages: [
        { role: "system", content: opts.systemPrompt },
        { role: "user", content: opts.userPrompt, ...(opts.imageDataUrls?.length ? { imageDataUrls: opts.imageDataUrls } : {}) },
      ],
    });
    return { reply: res.reply.trim(), modelUsed: res.model, source: "openai-compatible" as const };
  };

  if (isExplicitApi && hasApiProvider) {
    try { return await tryApi(); } catch (err) { if (planConnected) return tryPlan(); throw err; }
  }
  if (planConnected) {
    try { return await tryPlan(); } catch (err) { if (hasApiProvider) return tryApi(); throw err; }
  }
  if (hasApiProvider) return tryApi();
  throw new Error(opts.emptyChannelError);
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>; } catch { return null; }
}

function pickStr(v: unknown, fallback: string): string {
  return typeof v === "string" && v.trim() ? v.trim() : fallback;
}

export async function generateTargetedQuiz(input: GenerateQuizInput): Promise<GenerateQuizResult> {
  const count = Math.max(1, Math.min(5, input.questionCount || 3));
  const userPrompt = [
    `你是中国重点高中金牌${input.subject}命题老师。请围绕本节课程与学生的个性化学习档案，生成 ${count} 道高针对性练习题，并给出完整标准答案与详细分步解析。`,
    `【课程名称】${input.courseTitle}`,
    `【学科】${input.subject}`,
    `【难度档位】${input.difficulty}`,
    input.description ? `【知识点范围】${input.description}` : "",
    input.topicSummary ? `【核心考点】${input.topicSummary.slice(0, 600)}` : "",
    input.focusNote ? `【学生特别薄弱/指定方向】${input.focusNote}` : "",
    formatLearnerProfileBlock(input.learnerProfile),
    `严格要求：\n1. 优先针对档案中标注为「[曾有疑问]」和「[待掌握]」的薄弱点出题，避开已彻底掌握的纯机械重复题。\n2. 题目必须紧扣本节知识点，有清晰的已知条件和设问，适合学生在草稿纸上手写作答后拍照核对。\n3. 只返回合法 JSON 对象（不要用 markdown 代码块包裹，不要输出多余说明），格式严格如下：\n{"quizTitle":"本节针对性巩固训练","questions":[{"id":"q1","knowledgePoint":"考点名称","stem":"完整题干（含小题号）","hint":"不剧透答案的审题/思路提示","answer":"简洁明确的标准答案","detailedSolution":"分步骤详细解析，标出易错点"}]}`,
  ].filter(Boolean).join("\n");

  const completion = await runSmartAiCompletion({
    ...input,
    temperature: 0.4,
    systemPrompt: "你是严谨的中国高中命题专家。只输出合法 JSON，不输出任何额外解释。",
    userPrompt,
    emptyChannelError: "尚未检测到可用的 AI 通道。请前往「AI 连接中心」登录 ChatGPT 套餐 / OpenRouter，或配置 DeepSeek / Gemini / Claude 等任意 API Key 后再生成题目。",
  });

  const parsed = extractJsonObject(completion.reply);
  const rawList = Array.isArray(parsed?.questions) ? (parsed.questions as Record<string, unknown>[]) : [];
  const questions: GeneratedQuizQuestion[] = rawList
    .filter((q) => q && typeof q.stem === "string" && q.stem.trim())
    .map((q, i) => ({
      id: pickStr(q.id, `q${i + 1}`),
      knowledgePoint: pickStr(q.knowledgePoint, "核心考点"),
      stem: (q.stem as string).trim(),
      hint: pickStr(q.hint, "先列出已知条件与定义/公式，再分步化简或推导。"),
      answer: pickStr(q.answer, "详见下方分步解析"),
      detailedSolution: pickStr(q.detailedSolution, "请对照本节核心定义与公式核查每一步推导。"),
    }));

  if (!questions.length) throw new Error("AI 已返回内容，但题目 JSON 格式解析失败，请点击「重新生成题目」重试。");
  return {
    quizTitle: pickStr(parsed?.quizTitle, `${input.courseTitle} · ${input.difficulty}针对性训练`),
    difficulty: input.difficulty,
    source: completion.source,
    modelUsed: completion.modelUsed,
    questions,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateLessonReport(input: GenerateLessonReportInput): Promise<GeneratedLessonReport> {
  const notesSummary = input.notes.length
    ? input.notes.map((n, i) => `${i + 1}. ${n.kind === "doubt" ? "【不懂的点】" : "【课堂笔记】"} ${n.text || "（仅图片笔记）"}${n.imageDataUrl ? "（附有学生粘贴/上传的课堂截图）" : ""}`).join("\n")
    : "（学生本次未填写额外笔记或疑问）";

  const userPrompt = [
    `请你担任中国重点高中${input.subject}金牌导师，为刚完成本节学习的学生生成一份高质量的《结课学习报告文档》（使用清晰美观的 Markdown 排版）。`,
    `【课程名称】${input.courseTitle}`,
    `【学科】${input.subject}`,
    input.description ? `【课程范围】${input.description}` : "",
    input.topicSummary ? `【核心考点】${input.topicSummary.slice(0, 600)}` : "",
    input.checklistCompleted?.length ? `【已完成自测项】${input.checklistCompleted.join("；")}` : "",
    input.checklistPending?.length ? `【待巩固自测项】${input.checklistPending.join("；")}` : "",
    `【学生课堂笔记与不懂的点】\n${notesSummary}`,
    `请严格按以下 Markdown 结构输出完整文档：\n# 《${input.courseTitle}》结课学习报告\n## 1. 本节核心知识脉络（提炼 3-5 条关键结论与公式）\n## 2. 「不懂的点」逐一拆解与答疑（针对学生记录的疑问给出通俗直觉+规范解法；若无疑问则总结本节最高频 2 个易错坑）\n## 3. 课堂笔记结构化整理（将零散笔记整理成可直接复习的卡片要点）\n## 4. 下一步复习与消化日建议（给出具体 10 分钟复盘动作）`,
  ].filter(Boolean).join("\n\n");

  const completion = await runSmartAiCompletion({
    ...input,
    temperature: 0.4,
    systemPrompt: "你是严谨且富有启发性的高中学科导师，擅长将学生的课堂笔记、截图与疑问整理为结构清晰的 Markdown 结课学习报告文档。",
    userPrompt,
    imageDataUrls: input.notes.map((n) => n.imageDataUrl).filter((u): u is string => Boolean(u)).slice(0, 3),
    emptyChannelError: "尚未检测到可用的 AI 通道。请前往「AI 连接中心」登录 ChatGPT 套餐 / OpenRouter，或配置 DeepSeek / Gemini / Claude 等任意 API Key 后再生成结课学习报告。",
  });

  return { title: `《${input.courseTitle}》结课学习报告`, markdown: completion.reply, modelUsed: completion.modelUsed, source: completion.source, generatedAt: new Date().toISOString() };
}

export async function explainStudentDoubt(input: ExplainDoubtInput): Promise<ExplainDoubtResult> {
  const userPrompt = [
    `你是 StudyLaunch 内置的中国重点高中${input.subject}金牌一对一导师。`,
    `学生正在学习本节课程，并提交了一个「不懂的点 / 不会的题」。请先通读下方的《个性化学习档案》，再严格按照 5 段结构进行深度、个性化、手把手的详细讲解（不要敷衍，不要跳步）：`,
    `【课程上下文】\n- 课程名称：${input.courseTitle}\n- 所属学科：${input.subject}`,
    input.description ? `- 知识点范围：${input.description}` : "",
    input.topicSummary ? `- 本节核心考点：${input.topicSummary.slice(0, 500)}` : "",
    formatLearnerProfileBlock(input.learnerProfile),
    `【本次学生提交的「不懂的点 / 错题」】\n${input.doubtText?.trim() || "（学生上传了题目/板书截图，请结合截图内容详细讲解）"}`,
    `【个性化讲解要求】\n- 如果本题与档案中标注的「[曾有疑问]」或「[待掌握]」有关，请在讲解中明确点出“你之前在这里也有过疑问，我们趁这次彻底打通”；\n- 善用档案中标注为「[已掌握]」的知识点做类比迁移，并自然呼应学生「[个人笔记]」里的写法。`,
    `【必须严格按以下 5 部分输出】\n### 1. 一句话通俗直觉（费曼类比）\n用最直观的生活类比或物理/数学图像，1-2 句话让学生瞬间明白“为什么会这样”。\n### 2. 核心原理与公式依据\n列出解决这个疑问必须用到的原始定义、定理或方程式，并标出适用前提。\n### 3. 手把手分步拆解\n按「第一步 → 第二步 → 第三步」逐行推导，每一步说明“为什么要这么做”，绝不跳步。\n### 4. 高频易错坑与个人薄弱点关联\n指出 1-2 个考试中最容易在这里丢分的陷阱及避坑口诀，并与学生的历史疑问/薄弱点建立关联。\n### 5. 30 秒微检验\n出一道极简变式小问（暂不直接给最终数字，给提示方向），帮助学生确认自己真的听懂了。`,
  ].filter(Boolean).join("\n");

  const completion = await runSmartAiCompletion({
    ...input,
    temperature: 0.35,
    systemPrompt: "你是 StudyLaunch 内置的高中学科金牌导师，擅长把学生零散的疑问与课程体系融合，给出结构清晰、绝不跳步的深度讲解。",
    userPrompt,
    imageDataUrls: input.imageDataUrl ? [input.imageDataUrl] : undefined,
    emptyChannelError: "尚未检测到可用的 AI 通道。请前往「AI 连接中心」登录 ChatGPT 套餐 / OpenRouter，或配置 DeepSeek / Gemini / Claude 等任意 API Key 后再让 AI 详细讲解。",
  });

  return { explanation: completion.reply, modelUsed: completion.modelUsed, source: completion.source, explainedAt: new Date().toISOString() };
}
