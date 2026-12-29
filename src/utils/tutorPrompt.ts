import type { GeminiLearningPack, StudyEvent } from "../types/study.js";

export type TutorStyle = "feynman" | "exam_sprint" | "mistake_clinic";

export const TUTOR_STYLES: Array<{
  id: TutorStyle;
  label: string;
  hint: string;
}> = [
  { id: "feynman", label: "费曼启发式讲课", hint: "从生活直觉切入，一步步反问引导" },
  { id: "exam_sprint", label: "高一考点速通", hint: "直击高频考点、题型模板与限时自测" },
  { id: "mistake_clinic", label: "易错点精讲", hint: "专攻典型陷阱、边界条件与变式辨析" },
];

export function buildCourseTutorPrompt(
  event: StudyEvent,
  pack: GeminiLearningPack | null,
  checkedItems: boolean[],
  style: TutorStyle
): string {
  const roleMap: Record<TutorStyle, string> = {
    feynman:
      "请你担任一位擅长「费曼教学法」的高一金牌名师，用通俗直觉+由浅入深的方式为我讲透这节课，每次讲解一个核心概念后用 1 个简短提问确认我是否真懂，再进入下一步。",
    exam_sprint:
      "请你担任中国新教材（人教版优先）高一学科冲刺教练，帮我在本节计划时间内高效掌握最核心的考纲定义、公式推导、典型母题解法与答题规范。",
    mistake_clinic:
      "请你担任高一错题诊断导师，围绕本节最容易失分的 3-4 个经典陷阱（如隐含定义域、边界开闭、受力突变、守恒条件等）进行对比剖析，并给出防错口诀。",
  };

  const pendingChecklist = (pack?.practiceChecklist || []).filter(
    (_, idx) => !checkedItems[idx]
  );

  const lines: string[] = [
    roleMap[style],
    "",
    "【当前学习日程】",
    `- 课程名称：${event.title}`,
    `- 所属学科：${event.subject}（${event.date} ${event.startTime}-${event.endTime}）`,
    `- 知识点范围：${event.description}`,
  ];

  if (pack?.topicSummary) {
    lines.push("", "【核心考点速览】", pack.topicSummary);
  }

  if (pendingChecklist.length > 0) {
    lines.push(
      "",
      "【我尚未完成的自测目标】",
      ...pendingChecklist.map((item, i) => `${i + 1}. ${item}`)
    );
  }

  lines.push(
    "",
    "【讲课要求】",
    "1. 请先用 3 句话建立本节知识框架，再分模块讲解核心概念与例题。",
    "2. 数学/理化公式请清晰写出推导前提和适用条件，不要跳步。",
    "3. 讲完后出 2 道由易到难的随堂小测（先只给题目，等我作答后再批改解析）。",
    "4. 如果教材版本（如人教A/B版）有差异，请明确指出。现在请开始讲课！"
  );

  return lines.join("\n");
}

export function buildChatGptLaunchUrl(prompt: string): string {
  return `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`;
}
