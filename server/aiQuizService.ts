import { callChatGptPlanResponses, getChatGptPlanStatus } from "./chatgptPlanService.js";

export interface LearnerProfileContext {
  studentName?: string;
  masteredItems?: string[];
  unmasteredItems?: string[];
  pastDoubts?: string[];
  personalNotes?: string[];
  pastReportSummary?: string;
}

export function formatLearnerProfileBlock(
  profile?: LearnerProfileContext
): string {
  if (!profile) return "";
  const sections: string[] = [];

  if (profile.studentName?.trim()) {
    sections.push(`- 学生档案：${profile.studentName.trim()}`);
  }
  if (profile.pastDoubts && profile.pastDoubts.length > 0) {
    sections.push(
      `【标注·用户曾经有疑问的点（高优先级突破，讲解/出题时务必关联并彻底扫清这些历史卡点）】\n` +
        profile.pastDoubts
          .slice(0, 8)
          .map((d, i) => `  ${i + 1}. [曾有疑问] ${d}`)
          .join("\n")
    );
  }
  if (profile.unmasteredItems && profile.unmasteredItems.length > 0) {
    sections.push(
      `【标注·用户尚未掌握的自测薄弱项（重点强化与针对性拆解）】\n` +
        profile.unmasteredItems
          .slice(0, 8)
          .map((u, i) => `  ${i + 1}. [待掌握] ${u}`)
          .join("\n")
    );
  }
  if (profile.masteredItems && profile.masteredItems.length > 0) {
    sections.push(
      `【标注·用户已经掌握的点（无需从零啰嗦，可直接作为类比迁移的跳板）】\n` +
        profile.masteredItems
          .slice(0, 8)
          .map((m, i) => `  ${i + 1}. [已掌握] ${m}`)
          .join("\n")
    );
  }
  if (profile.personalNotes && profile.personalNotes.length > 0) {
    sections.push(
      `【标注·用户亲手记录的课堂笔记（尊重其个人理解习惯，讲解时可自然呼应）】\n` +
        profile.personalNotes
          .slice(0, 8)
          .map((n, i) => `  ${i + 1}. [个人笔记] ${n}`)
          .join("\n")
    );
  }
  if (profile.pastReportSummary?.trim()) {
    sections.push(
      `【标注·本节/近期学习报告摘要】\n  ${profile.pastReportSummary.trim().slice(0, 320)}`
    );
  }

  if (sections.length === 0) return "";
  return `=== StudyLaunch 个性化学习档案（系统自动标注）===\n${sections.join("\n")}`;
}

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
  learnerProfile?: LearnerProfileContext;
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
  const profileBlock = formatLearnerProfileBlock(input.learnerProfile);
  return [
    `你是中国重点高中金牌${input.subject}命题老师。请围绕本节课程与学生的个性化学习档案，生成 ${count} 道高针对性练习题，并给出完整标准答案与详细分步解析。`,
    `【课程名称】${input.courseTitle}`,
    `【学科】${input.subject}`,
    `【难度档位】${input.difficulty}`,
    input.description ? `【知识点范围】${input.description}` : "",
    input.topicSummary ? `【核心考点】${input.topicSummary.slice(0, 600)}` : "",
    input.focusNote ? `【学生特别薄弱/指定方向】${input.focusNote}` : "",
    profileBlock,
    `严格要求：`,
    `1. 优先针对档案中标注为「[曾有疑问]」和「[待掌握]」的薄弱点出题，避开已彻底掌握的纯机械重复题。`,
    `2. 题目必须紧扣本节知识点，有清晰的已知条件和设问，适合学生在草稿纸上手写作答后拍照核对。`,
    `3. 只返回合法 JSON 对象（不要用 markdown 代码块包裹，不要输出多余说明），格式严格如下：`,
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

  // 3. Require real AI connection (do not silently fake AI quiz with local templates)
  throw new Error(
    "尚未连接 AI 端口。请先在「AI 专区 → AI 讲课与连接」中完成 Sign in with ChatGPT 登录，或配置 OpenRouter / OpenAI API Key 后再生成题目。"
  );
}

export interface LessonNoteItem {
  id: string;
  kind: "note" | "doubt";
  text: string;
  imageDataUrl?: string;
  createdAt: string;
}

export interface GenerateLessonReportInput {
  courseTitle: string;
  subject: string;
  description?: string;
  topicSummary?: string;
  checklistCompleted?: string[];
  checklistPending?: string[];
  notes: LessonNoteItem[];
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface GeneratedLessonReport {
  title: string;
  markdown: string;
  modelUsed: string;
  source: "chatgpt-plan" | "openai-compatible";
  generatedAt: string;
}

export async function generateLessonReport(
  input: GenerateLessonReportInput
): Promise<GeneratedLessonReport> {
  const notesSummary = input.notes.length
    ? input.notes
        .map((n, idx) => {
          const tag = n.kind === "doubt" ? "【不懂的点】" : "【课堂笔记】";
          const imgNote = n.imageDataUrl ? "（附有学生粘贴/上传的课堂截图）" : "";
          return `${idx + 1}. ${tag} ${n.text || "（仅图片笔记）"}${imgNote}`;
        })
        .join("\n")
    : "（学生本次未填写额外笔记或疑问）";

  const prompt = [
    `请你担任中国重点高中${input.subject}金牌导师，为刚完成本节学习的学生生成一份高质量的《结课学习报告文档》（使用清晰美观的 Markdown 排版）。`,
    `【课程名称】${input.courseTitle}`,
    `【学科】${input.subject}`,
    input.description ? `【课程范围】${input.description}` : "",
    input.topicSummary ? `【核心考点】${input.topicSummary.slice(0, 600)}` : "",
    input.checklistCompleted?.length
      ? `【已完成自测项】${input.checklistCompleted.join("；")}`
      : "",
    input.checklistPending?.length
      ? `【待巩固自测项】${input.checklistPending.join("；")}`
      : "",
    `【学生课堂笔记与不懂的点】\n${notesSummary}`,
    `请严格按以下 Markdown 结构输出完整文档：`,
    `# 《${input.courseTitle}》结课学习报告`,
    `## 1. 本节核心知识脉络（提炼 3-5 条关键结论与公式）`,
    `## 2. 「不懂的点」逐一拆解与答疑（针对学生记录的疑问给出通俗直觉+规范解法；若无疑问则总结本节最高频 2 个易错坑）`,
    `## 3. 课堂笔记结构化整理（将零散笔记整理成可直接复习的卡片要点）`,
    `## 4. 下一步复习与消化日建议（给出具体 10 分钟复盘动作）`,
  ]
    .filter(Boolean)
    .join("\n\n");

  // 1. Official Sign in with ChatGPT OAuth
  if (
    getChatGptPlanStatus().state === "connected" &&
    (input.provider === "chatgpt-plan" || !input.apiKey)
  ) {
    const { reply, model } = await callChatGptPlanResponses({
      messages: [
        {
          role: "system",
          content:
            "你是严谨且富有启发性的高中学科导师，擅长将学生的课堂笔记、截图与疑问整理为结构清晰的 Markdown 结课学习报告文档。",
        },
        { role: "user", content: prompt },
      ],
      model: input.model,
    });
    return {
      title: `《${input.courseTitle}》结课学习报告`,
      markdown: reply.trim(),
      modelUsed: model,
      source: "chatgpt-plan",
      generatedAt: new Date().toISOString(),
    };
  }

  // 2. OpenRouter / OpenAI-compatible API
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

    // Build multimodal content if student pasted/uploaded screenshots
    const imageNotes = input.notes.filter((n) => n.imageDataUrl).slice(0, 3);
    const userContent: unknown =
      imageNotes.length > 0
        ? [
            { type: "text", text: prompt },
            ...imageNotes.map((n) => ({
              type: "image_url",
              image_url: { url: n.imageDataUrl },
            })),
          ]
        : prompt;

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
              "你是严谨且富有启发性的高中学科导师，擅长将学生的课堂笔记、截图与疑问整理为结构清晰的 Markdown 结课学习报告文档。",
          },
          { role: "user", content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(
        `AI 生成学习报告失败 (HTTP ${resp.status}): ${errText.slice(0, 200)}`
      );
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const markdown = data.choices?.[0]?.message?.content?.trim();
    if (!markdown) {
      throw new Error("AI 返回的结课学习报告为空，请重试。");
    }

    return {
      title: `《${input.courseTitle}》结课学习报告`,
      markdown,
      modelUsed: resolvedModel,
      source: "openai-compatible",
      generatedAt: new Date().toISOString(),
    };
  }

  throw new Error(
    "尚未连接 AI 端口。请先在「AI 专区 → AI 讲课与连接」中登录 ChatGPT 套餐，或配置 OpenRouter / OpenAI API Key 后再生成结课学习报告。"
  );
}

export interface ExplainDoubtInput {
  courseTitle: string;
  subject: string;
  description?: string;
  topicSummary?: string;
  doubtText: string;
  imageDataUrl?: string;
  learnerProfile?: LearnerProfileContext;
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface ExplainDoubtResult {
  explanation: string;
  modelUsed: string;
  source: "chatgpt-plan" | "openai-compatible";
  explainedAt: string;
}

export async function explainStudentDoubt(
  input: ExplainDoubtInput
): Promise<ExplainDoubtResult> {
  const profileBlock = formatLearnerProfileBlock(input.learnerProfile);
  // Proprietary built-in teaching prompt fused automatically with the student's personalized profile, doubt & course context
  const fusedPrompt = [
    `你是 StudyLaunch 内置的中国重点高中${input.subject}金牌一对一导师。`,
    `学生正在学习本节课程，并提交了一个「不懂的点 / 不会的题」。请先通读下方的《个性化学习档案》，再严格按照 5 段结构进行深度、个性化、手把手的详细讲解（不要敷衍，不要跳步）：`,
    `【课程上下文】`,
    `- 课程名称：${input.courseTitle}`,
    `- 所属学科：${input.subject}`,
    input.description ? `- 知识点范围：${input.description}` : "",
    input.topicSummary ? `- 本节核心考点：${input.topicSummary.slice(0, 500)}` : "",
    profileBlock,
    `【本次学生提交的「不懂的点 / 错题」】`,
    input.doubtText?.trim() || "（学生上传了题目/板书截图，请结合截图内容详细讲解）",
    `【个性化讲解要求】`,
    `- 如果本题与档案中标注的「[曾有疑问]」或「[待掌握]」有关，请在讲解中明确点出“你之前在这里也有过疑问，我们趁这次彻底打通”；`,
    `- 善用档案中标注为「[已掌握]」的知识点做类比迁移，并自然呼应学生「[个人笔记]」里的写法。`,
    `【必须严格按以下 5 部分输出】`,
    `### 1. 一句话通俗直觉（费曼类比）`,
    `用最直观的生活类比或物理/数学图像，1-2 句话让学生瞬间明白“为什么会这样”。`,
    `### 2. 核心原理与公式依据`,
    `列出解决这个疑问必须用到的原始定义、定理或方程式，并标出适用前提。`,
    `### 3. 手把手分步拆解`,
    `按「第一步 → 第二步 → 第三步」逐行推导，每一步说明“为什么要这么做”，绝不跳步。`,
    `### 4. 高频易错坑与个人薄弱点关联`,
    `指出 1-2 个考试中最容易在这里丢分的陷阱及避坑口诀，并与学生的历史疑问/薄弱点建立关联。`,
    `### 5. 30 秒微检验`,
    `出一道极简变式小问（暂不直接给最终数字，给提示方向），帮助学生确认自己真的听懂了。`,
  ]
    .filter(Boolean)
    .join("\n");

  // 1. Official Sign in with ChatGPT OAuth
  if (
    getChatGptPlanStatus().state === "connected" &&
    (input.provider === "chatgpt-plan" || !input.apiKey)
  ) {
    const { reply, model } = await callChatGptPlanResponses({
      messages: [
        {
          role: "system",
          content:
            "你是 StudyLaunch 内置的高中学科金牌导师，擅长把学生零散的疑问与课程体系融合，给出结构清晰、绝不跳步的深度讲解。",
        },
        { role: "user", content: fusedPrompt },
      ],
      model: input.model,
    });
    return {
      explanation: reply.trim(),
      modelUsed: model,
      source: "chatgpt-plan",
      explainedAt: new Date().toISOString(),
    };
  }

  // 2. OpenRouter / OpenAI-compatible API (supports multimodal screenshot)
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

    const userContent: unknown = input.imageDataUrl
      ? [
          { type: "text", text: fusedPrompt },
          { type: "image_url", image_url: { url: input.imageDataUrl } },
        ]
      : fusedPrompt;

    const resp = await fetch(`${resolvedBase}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${resolvedKey}`,
      },
      body: JSON.stringify({
        model: resolvedModel,
        temperature: 0.35,
        messages: [
          {
            role: "system",
            content:
              "你是 StudyLaunch 内置的高中学科金牌导师，擅长把学生零散的疑问与课程体系融合，给出结构清晰、绝不跳步的深度讲解。",
          },
          { role: "user", content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      throw new Error(
        `AI 讲解失败 (HTTP ${resp.status}): ${errText.slice(0, 200)}`
      );
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const explanation = data.choices?.[0]?.message?.content?.trim();
    if (!explanation) {
      throw new Error("AI 未返回讲解内容，请重试。");
    }

    return {
      explanation,
      modelUsed: resolvedModel,
      source: "openai-compatible",
      explainedAt: new Date().toISOString(),
    };
  }

  throw new Error(
    "尚未连接 AI 端口。请先在「AI 专区 → AI 讲课与连接」中登录 ChatGPT 套餐，或配置 OpenRouter / OpenAI API Key 后再让 AI 详细讲解。"
  );
}


