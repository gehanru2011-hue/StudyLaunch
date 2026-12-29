import { callChatGptPlanResponses, getChatGptPlanStatus } from "./chatgptPlanService.js";

export interface GeneratedQuizQuestion {
  id: string;
  knowledgePoint: string;
  stem: string;
  hint: string;
  answer: string;
  detailedSolution: string;
}

export interface GenerateQuizInput {
  courseTitle: string;
  subject: string;
  description?: string;
  topicSummary?: string;
  difficulty: "基础巩固" | "同步提升" | "压轴冲刺";
  questionCount: number;
  focusNote?: string;
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface GenerateQuizResult {
  quizTitle: string;
  difficulty: string;
  source: "chatgpt-plan" | "openai-compatible" | "local-fallback";
  modelUsed: string;
  questions: GeneratedQuizQuestion[];
  generatedAt: string;
}

function buildQuizPrompt(input: GenerateQuizInput): string {
  const count = Math.max(1, Math.min(5, input.questionCount || 3));
  return [
    `你是中国重点高中金牌${input.subject}命题老师。请围绕本节课程生成 ${count} 道高针对性练习题，并给出完整标准答案与详细分步解析。`,
    `【课程名称】${input.courseTitle}`,
    `【学科】${input.subject}`,
    `【难度档位】${input.difficulty}`,
    input.description ? `【知识点范围】${input.description}` : "",
    input.topicSummary ? `【核心考点】${input.topicSummary.slice(0, 600)}` : "",
    input.focusNote ? `【学生特别薄弱/指定方向】${input.focusNote}` : "",
    `严格要求：`,
    `1. 题目必须紧扣本节知识点，有清晰的已知条件和设问，适合学生在草稿纸上手写作答后拍照核对。`,
    `2. 只返回合法 JSON 对象（不要用 markdown 代码块包裹，不要输出多余说明），格式严格如下：`,
    `{"quizTitle":"本节针对性巩固训练","questions":[{"id":"q1","knowledgePoint":"考点名称","stem":"完整题干（含小题号）","hint":"不剧透答案的审题/思路提示","answer":"简洁明确的标准答案","detailedSolution":"分步骤详细解析，标出易错点"}]}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function normalizeQuestions(
  parsed: Record<string, unknown> | null,
  fallbackCount: number
): GeneratedQuizQuestion[] | null {
  if (!parsed || !Array.isArray(parsed.questions)) return null;
  const list: GeneratedQuizQuestion[] = [];
  for (let i = 0; i < parsed.questions.length; i++) {
    const q = parsed.questions[i] as Record<string, unknown>;
    if (!q || typeof q.stem !== "string" || !q.stem.trim()) continue;
    list.push({
      id: typeof q.id === "string" && q.id.trim() ? q.id.trim() : `q${i + 1}`,
      knowledgePoint:
        typeof q.knowledgePoint === "string" && q.knowledgePoint.trim()
          ? q.knowledgePoint.trim()
          : "核心考点",
      stem: q.stem.trim(),
      hint:
        typeof q.hint === "string" && q.hint.trim()
          ? q.hint.trim()
          : "先列出已知条件与定义/公式，再分步化简或推导。",
      answer:
        typeof q.answer === "string" && q.answer.trim()
          ? q.answer.trim()
          : "详见下方分步解析",
      detailedSolution:
        typeof q.detailedSolution === "string" && q.detailedSolution.trim()
          ? q.detailedSolution.trim()
          : "请对照本节核心定义与公式核查每一步推导。",
    });
  }
  return list.length >= Math.min(1, fallbackCount) ? list : null;
}

export function buildLocalFallbackQuiz(input: GenerateQuizInput): GenerateQuizResult {
  const count = Math.max(1, Math.min(5, input.questionCount || 3));
  const topic = input.courseTitle.replace(/^\[Day\s*\d+\]\s*/i, "").trim();
  const focus = input.focusNote?.trim()
    ? `（重点围绕「${input.focusNote.trim()}」）`
    : "";

  const templates: GeneratedQuizQuestion[] = [
    {
      id: "q1",
      knowledgePoint: `${input.subject} · 核心概念辨析`,
      stem: `【概念与应用】结合「${topic}」${focus}，请用自己的语言写出本节最核心的 2 条定义或规律，并举出 1 个典型反例或易错边界条件。`,
      hint: "先回顾课本定义中的限定词（如条件、范围、守恒或适用前提），再思考去掉该限定词后会发生什么。",
      answer: `核心定义需完整包含前提条件与结论；反例应准确指出忽略限定条件导致的典型错误。`,
      detailedSolution: `第一步：写出「${topic}」中核心概念的完整表述，圈出关键词与适用前提。\n第二步：对照课堂例题，列出 1 个最容易忽略的边界条件（例如定义域、受力方向、反应条件或单位换算）。\n第三步：自查是否能不看笔记完整复述。`,
    },
    {
      id: "q2",
      knowledgePoint: `${input.subject} · 规范推导与计算`,
      stem: `【${input.difficulty} · 过程书写】针对「${topic}」中的典型例题模型${focus}，请在草稿纸上完整写出：已知条件提取 → 核心公式/方程式列出 → 分步推导/计算 → 最终结论与单位检查。`,
      hint: "严格按高考/期中阅卷踩分点分行书写，不要跳步。",
      answer: `解题过程需包含「公式/依据 + 代入过程 + 规范结果」三部分踩分点。`,
      detailedSolution: `第一步：审题标出所有显性与隐含条件。\n第二步：写出原始公式或核心原理（阅卷核心给分点）。\n第三步：分步代入并化简，避免口算跳步导致符号或系数错误。\n第四步：回代检验结果的合理性与量纲/定义域。`,
    },
    {
      id: "q3",
      knowledgePoint: `${input.subject} · 综合变式与易错复盘`,
      stem: `【变式迁移】如果将「${topic}」中的核心条件改变（例如参数含字母讨论、条件反转或多过程衔接）${focus}，解题思路需要增加哪一步分类讨论或验证？请写出你的完整分析框架。`,
      hint: "思考“什么临界点会导致结论或表达式发生变化”。",
      answer: `需先找到临界点/分界条件，再按区间或情况逐一讨论，最后汇总并检验是否满足原题约束。`,
      detailedSolution: `第一步：识别影响结论的关键参数或临界状态。\n第二步：按临界点划分区间，分别列出对应关系式。\n第三步：检查每种情况是否与前提矛盾，舍去增根或不合题意的解。\n第四步：总结本题对应的通法，记入错题本。`,
    },
    {
      id: "q4",
      knowledgePoint: `${input.subject} · 图表与模型转化`,
      stem: `【数形/模型结合】请为「${topic}」画出一张结构简图（如函数草图、受力分析图、实验装置或反应转化网络），并在图旁标注 2 个关键推导结论。`,
      hint: "把抽象文字转化为直观图形，标出坐标轴、方向或转化条件。",
      answer: `图示清晰标出关键点/方向/条件，且与旁注推导结论一一对应。`,
      detailedSolution: `第一步：画出规范草图，标全关键要素。\n第二步：从图中读出关键特征（交点、斜率、守恒关系或转化路径）。\n第三步：用简短文字写出由图得出的结论。`,
    },
    {
      id: "q5",
      knowledgePoint: `${input.subject} · 限时综合自测`,
      stem: `【限时检验】结合「${topic}」的全部考点${focus}，自行设计一道本节最可能出现在期中考试中的中档题，并写出你自己的完整解答。`,
      hint: "模仿课本例题或 B 站老师强调的“高频考法”来设置条件。",
      answer: `自编题条件自洽无矛盾，解答步骤完整且能检验本节核心方法。`,
      detailedSolution: `第一步：明确你想考查的 1-2 个核心考点。\n第二步：给出必要且不冗余的已知条件。\n第三步：完整写出标准解答并标注易错提醒。`,
    },
  ];

  return {
    quizTitle: `${topic} · ${input.difficulty}针对性训练`,
    difficulty: input.difficulty,
    source: "local-fallback",
    modelUsed: "local-targeted-engine",
    questions: templates.slice(0, count),
    generatedAt: new Date().toISOString(),
  };
}

export async function generateTargetedQuiz(
  input: GenerateQuizInput
): Promise<GenerateQuizResult> {
  const prompt = buildQuizPrompt(input);
  const count = Math.max(1, Math.min(5, input.questionCount || 3));

  // 1. Prefer official Sign in with ChatGPT OAuth if connected
  if (
    getChatGptPlanStatus().state === "connected" &&
    (input.provider === "chatgpt-plan" || !input.apiKey)
  ) {
    try {
      const { reply, model } = await callChatGptPlanResponses({
        messages: [
          {
            role: "system",
            content:
              "你是严谨的中国高中命题专家。只输出合法 JSON，不输出任何额外解释。",
          },
          { role: "user", content: prompt },
        ],
        model: input.model,
      });
      const parsed = extractJsonObject(reply);
      const questions = normalizeQuestions(parsed, count);
      if (questions && questions.length > 0) {
        return {
          quizTitle:
            typeof parsed?.quizTitle === "string" && parsed.quizTitle.trim()
              ? parsed.quizTitle.trim()
              : `${input.courseTitle} · ${input.difficulty}针对性训练`,
          difficulty: input.difficulty,
          source: "chatgpt-plan",
          modelUsed: model,
          questions,
          generatedAt: new Date().toISOString(),
        };
      }
    } catch {
      // fall through to API key or local fallback
    }
  }

  // 2. OpenRouter / Custom / Server OpenAI-compatible API
  const resolvedKey = input.apiKey?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
  if (resolvedKey) {
    const resolvedBase = (
      input.baseUrl?.trim() ||
      (input.provider === "openrouter"
        ? "https://openrouter.ai/api/v1"
        : "https://api.openai.com/v1")
    ).replace(/\/+$/, "");
    const resolvedModel =
      input.model?.trim() ||
      (input.provider === "openrouter" ? "openai/gpt-4o-mini" : "gpt-4o-mini");

    try {
      const resp = await fetch(`${resolvedBase}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${resolvedKey}`,
        },
        body: JSON.stringify({
          model: resolvedModel,
          temperature: 0.4,
          messages: [
            {
              role: "system",
              content:
                "你是严谨的中国高中命题专家。只输出合法 JSON，不输出任何额外解释。",
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (resp.ok) {
        const data = (await resp.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = data.choices?.[0]?.message?.content || "";
        const parsed = extractJsonObject(content);
        const questions = normalizeQuestions(parsed, count);
        if (questions && questions.length > 0) {
          return {
            quizTitle:
              typeof parsed?.quizTitle === "string" && parsed.quizTitle.trim()
                ? parsed.quizTitle.trim()
                : `${input.courseTitle} · ${input.difficulty}针对性训练`,
            difficulty: input.difficulty,
            source: "openai-compatible",
            modelUsed: resolvedModel,
            questions,
            generatedAt: new Date().toISOString(),
          };
        }
      }
    } catch {
      // fall through to local fallback
    }
  }

  // 3. Always-available local targeted fallback
  return buildLocalFallbackQuiz(input);
}
