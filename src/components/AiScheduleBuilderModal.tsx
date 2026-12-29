import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookCopy,
  Check,
  Copy,
  Download,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from "lucide-react";
import type { StudyEvent } from "../types/study.js";

type SubjectName = StudyEvent["subject"];
import {
  TEXTBOOK_TEMPLATES,
  type StudentProfile,
} from "../data/scheduleTemplates.js";
import type { GptBridgeConfig } from "./AiTutorBridgePanel.js";

interface AiScheduleBuilderModalProps {
  open: boolean;
  onClose: () => void;
  currentEvents: StudyEvent[];
  students: StudentProfile[];
  activeStudentId: string;
  gptConfig: GptBridgeConfig;
  onSwitchStudent: (studentId: string) => void;
  onAddStudent: (profile: Omit<StudentProfile, "id" | "createdAt">) => void;
  onDeleteStudent: (studentId: string) => void;
  onApplySchedule: (events: StudyEvent[], label: string) => void;
}

const ALL_SUBJECTS: SubjectName[] = [
  "数学",
  "物理",
  "化学",
  "英语",
  "语文",
  "地理",
  "政治",
  "历史",
];

const EDITIONS = ["人教A版", "人教B版", "苏教版", "北师大版"] as const;
const GRADES = ["高一", "高二", "高三", "初三"] as const;

export function AiScheduleBuilderModal({
  open,
  onClose,
  currentEvents,
  students,
  activeStudentId,
  gptConfig,
  onSwitchStudent,
  onAddStudent,
  onDeleteStudent,
  onApplySchedule,
}: AiScheduleBuilderModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<"ai" | "templates" | "students">("ai");

  // AI Schedule Builder form state
  const [textbookEdition, setTextbookEdition] = useState<string>("人教A版");
  const [grade, setGrade] = useState<string>("高一");
  const [subjects, setSubjects] = useState<SubjectName[]>(["数学", "物理", "化学", "英语"]);
  const [startDate, setStartDate] = useState<string>("2026-12-29");
  const [endDate, setEndDate] = useState<string>("2027-01-04");
  const [dailyStartTime, setDailyStartTime] = useState<string>("08:15");
  const [dailyEndTime, setDailyEndTime] = useState<string>("21:30");
  const [digestEveryDays, setDigestEveryDays] = useState<number>(3);
  const [customGoal, setCustomGoal] = useState<string>("");

  const [generating, setGenerating] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [pastedJson, setPastedJson] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  // Add student state
  const [newStudentName, setNewStudentName] = useState("");
  const [newStudentGrade, setNewStudentGrade] = useState("高一");
  const [newStudentEdition, setNewStudentEdition] = useState("人教A版");

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  const integratedPrompt = useMemo(() => {
    const subjStr = (subjects.length ? subjects : ["数学", "物理", "化学"]).join("、");
    return [
      `请你担任国内顶尖中学学习规划专家，严格按以下参数为我生成可直接导入 StudyLaunch 的 JSON 课表：`,
      ``,
      `【学习时间与教材参数】`,
      `- 教材版本：${textbookEdition}`,
      `- 年级阶段：${grade}`,
      `- 涵盖学科：${subjStr}`,
      `- 学习日期范围：${startDate} 至 ${endDate}（时区：Asia/Shanghai）`,
      `- 每日开始学习时间：${dailyStartTime}`,
      `- 每日结束学习时间：${dailyEndTime}`,
      `- 消化复盘频率：每 ${digestEveryDays} 天安排 1 个「消化复盘日」（用于 SM-2 间隔重复与错题清零）`,
      customGoal.trim() ? `- 重点突破目标：${customGoal.trim()}` : "",
      ``,
      `【输出硬性规范】`,
      `1. 每节学科课 75-90 分钟，课间插入 15 分钟作息（category="routine"），12:00-13:45 安排午休；`,
      `2. 课程 title 必须包含「${textbookEdition}」真实教材章节号与核心知识点，便于 StudyLaunch 自动直达 B 站与国家中小学智慧教育平台视频；`,
      `3. 只输出合法 JSON（不要多余解释），结构如下：`,
      `{"events":[{"id":"ai-d1-1","dayLabel":"Day 1","date":"${startDate}","startTime":"${dailyStartTime}","endTime":"09:45","title":"${textbookEdition} 数学必修一 3.1 函数概念与表示","description":"核心考点与课后自测","category":"study","subject":"数学","completed":false}]}`,
    ]
      .filter(Boolean)
      .join("\n");
  }, [
    textbookEdition,
    grade,
    subjects,
    startDate,
    endDate,
    dailyStartTime,
    dailyEndTime,
    digestEveryDays,
    customGoal,
  ]);

  const toggleSubject = (s: SubjectName) => {
    setSubjects((prev) =>
      prev.includes(s) ? (prev.length > 1 ? prev.filter((x) => x !== s) : prev) : [...prev, s]
    );
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(integratedPrompt);
      setCopiedPrompt(true);
      setFeedback("已复制完整排课提示词！可粘贴到 ChatGPT / Claude / Gemini 生成 JSON 后粘贴回下方导入。");
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setFeedback("复制失败，请手动全选下方提示词复制。");
    }
  };

  const handleGenerateNow = async () => {
    setGenerating(true);
    setFeedback(null);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (gptConfig.apiKey) headers["x-gpt-api-key"] = gptConfig.apiKey;
      const resp = await fetch("/api/schedule/ai-generate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          textbookEdition,
          grade,
          subjects,
          startDate,
          endDate,
          dailyStartTime,
          dailyEndTime,
          digestEveryDays,
          customGoal,
          baseUrl: gptConfig.baseUrl || undefined,
          model: gptConfig.model || undefined,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        events?: StudyEvent[];
        generatedBy?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok || !Array.isArray(data.events) || data.events.length === 0) {
        throw new Error(data.error || "生成课表失败");
      }
      const modeLabel = data.generatedBy === "ai" ? "AI 智能排课" : "教材大纲自动排课";
      onApplySchedule(
        data.events,
        `${modeLabel} · ${textbookEdition} (${data.events.length} 节)`
      );
      setFeedback(
        `已生成并应用 ${data.events.length} 条课程（${modeLabel}，${startDate} 至 ${endDate}，每日 ${dailyStartTime}-${dailyEndTime}）。`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "排课失败，请稍后重试。");
    } finally {
      setGenerating(false);
    }
  };

  const handleImportPastedJson = () => {
    setFeedback(null);
    try {
      const cleaned = pastedJson
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned) as { events?: StudyEvent[] } | StudyEvent[];
      const list = Array.isArray(parsed) ? parsed : parsed.events;
      if (!Array.isArray(list) || list.length === 0) {
        throw new Error("未检测到有效的 events 数组");
      }
      const valid = list
        .filter((e) => e && e.date && e.startTime && e.endTime && e.title)
        .map((e, i) => ({
          ...e,
          id: e.id || `import-${Date.now()}-${i}`,
          completed: Boolean(e.completed),
        }));
      if (valid.length === 0) {
        throw new Error("JSON 中缺少 date / startTime / endTime / title 必填字段");
      }
      onApplySchedule(valid, `自定义导入课表 (${valid.length} 节)`);
      setPastedJson("");
      setFeedback(`成功导入 ${valid.length} 条 AI 生成的课表日程！`);
    } catch (err) {
      setFeedback(
        `JSON 解析失败：${err instanceof Error ? err.message : "请确认粘贴的是完整 JSON"}`
      );
    }
  };

  const handleExportTemplate = () => {
    const sanitized = currentEvents.map((e) => ({ ...e, completed: false }));
    const blob = new Blob(
      [
        JSON.stringify(
          {
            meta: {
              source: "StudyLaunch Shared Schedule Template",
              exportedAt: new Date().toISOString(),
            },
            events: sanitized,
          },
          null,
          2
        ),
      ],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `studylaunch-template-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback("已导出脱敏课表模板 JSON（已清空个人打卡状态，可直接分享给他人导入）。");
  };

  const handleImportJsonFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { events?: StudyEvent[] } | StudyEvent[];
      const list = Array.isArray(parsed) ? parsed : parsed.events;
      if (!Array.isArray(list) || list.length === 0) {
        throw new Error("模板文件中未包含 events 数组");
      }
      onApplySchedule(list, `已导入分享模板 · ${file.name} (${list.length} 节)`);
      setFeedback(`成功导入分享模板「${file.name}」（共 ${list.length} 节）。`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "模板导入失败");
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="max-w-[740px]!"
    >
      <div className="flex max-h-[86vh] flex-col">
        {/* Header */}
        <div className="hig-hairline-b flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-[#0071E3]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[#1D1D1F]">
                AI 教材排课 · 模板库 · 多学生档案
              </h2>
              <p className="text-[11px] text-[#6E6E73]">
                自定义起止学习时间与教材版本，一键生成课表、整合 AI 提示词或切换家庭成员
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="rounded-full p-2 text-[#6E6E73] transition hover:bg-[#F5F5F7]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="hig-hairline-b flex gap-1.5 bg-[#FAFAFC] px-6 py-2.5">
          {[
            { id: "ai", label: "AI 排课与提示词工坊", icon: Sparkles },
            { id: "templates", label: "教材模板与分享", icon: BookCopy },
            { id: "students", label: `多学生档案 (${students.length})`, icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id as typeof tab);
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-[#1D1D1F] text-white"
                    : "bg-white text-[#515154] hover:bg-[#EFEFF4]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="hig-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs">
          {feedback && (
            <div
              role="status"
              className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2.5 text-xs font-medium text-[#1D4ED8]"
            >
              {feedback}
            </div>
          )}

          {tab === "ai" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    教材版本
                  </label>
                  <select
                    value={textbookEdition}
                    onChange={(e) => setTextbookEdition(e.target.value)}
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  >
                    {EDITIONS.map((ed) => (
                      <option key={ed} value={ed}>
                        {ed}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    年级阶段
                  </label>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  >
                    {GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    开始学习日期
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    结束学习日期
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    每日开始学习时间
                  </label>
                  <input
                    type="time"
                    value={dailyStartTime}
                    onChange={(e) => setDailyStartTime(e.target.value)}
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  />
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    每日结束学习时间
                  </label>
                  <input
                    type="time"
                    value={dailyEndTime}
                    onChange={(e) => setDailyEndTime(e.target.value)}
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block font-semibold text-[#1D1D1F]">
                  选择排课学科
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_SUBJECTS.map((s) => {
                    const active = subjects.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => toggleSubject(s)}
                        className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                          active
                            ? "bg-[#0071E3] text-white"
                            : "bg-[#F5F5F7] text-[#515154] hover:bg-[#E5E5EA]"
                        }`}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    SM-2 消化复盘日频率（每几天 1 次）
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={7}
                    value={digestEveryDays}
                    onChange={(e) => setDigestEveryDays(Number(e.target.value) || 3)}
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-[#1D1D1F]">
                    薄弱点 / 重点突破目标（选填）
                  </label>
                  <input
                    type="text"
                    value={customGoal}
                    onChange={(e) => setCustomGoal(e.target.value)}
                    placeholder="例如：攻克函数单调性与牛顿第二定律"
                    className="hig-hairline w-full rounded-xl bg-[#FAFAFC] px-3 py-2"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void handleGenerateNow()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#0062C4] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{generating ? "正在智能排课..." : "一键生成并应用课表"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className="hig-hairline inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#1D1D1F] transition hover:bg-[#F5F5F7]"
                >
                  {copiedPrompt ? (
                    <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#0071E3]" aria-hidden="true" />
                  )}
                  <span>{copiedPrompt ? "已复制提示词" : "复制整合好的 AI 排课提示词"}</span>
                </button>
              </div>

              {/* Integrated Prompt Preview */}
              <div>
                <label className="mb-1 block font-semibold text-[#1D1D1F]">
                  内置整合提示词预览（已融合你的学习起止时间与教材版本）
                </label>
                <textarea
                  readOnly
                  rows={6}
                  value={integratedPrompt}
                  className="hig-hairline w-full rounded-xl bg-[#FAFAFC] p-3 font-mono text-[11px] leading-relaxed text-[#424245]"
                />
              </div>

              {/* Paste AI JSON back */}
              <div>
                <label className="mb-1 block font-semibold text-[#1D1D1F]">
                  粘贴任意外部 AI（ChatGPT / Claude / DeepSeek）返回的课表 JSON 一键导入
                </label>
                <textarea
                  rows={3}
                  value={pastedJson}
                  onChange={(e) => setPastedJson(e.target.value)}
                  placeholder='粘贴 {"events":[...]} 后点击下方导入'
                  className="hig-hairline w-full rounded-xl bg-white p-3 font-mono text-[11px]"
                />
                <button
                  type="button"
                  disabled={!pastedJson.trim()}
                  onClick={handleImportPastedJson}
                  className="mt-2 rounded-lg bg-[#1D1D1F] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#3A3A3C] disabled:opacity-40"
                >
                  解析并导入 AI JSON 课表
                </button>
              </div>
            </div>
          )}

          {tab === "templates" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAFAFC] p-3.5 hig-hairline">
                <div>
                  <div className="font-semibold text-[#1D1D1F]">
                    分享与复用课表模板
                  </div>
                  <div className="text-[11px] text-[#6E6E73]">
                    导出时会自动清空个人打卡进度，保护隐私，方便老师/家长分享给其他同学。
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleExportTemplate}
                    className="hig-hairline inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 font-semibold text-[#1D1D1F] hover:bg-[#F5F5F7]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    导出模板
                  </button>
                  <input
                    ref={importFileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        void handleImportJsonFile(f);
                        e.target.value = "";
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => importFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0071E3] px-3 py-1.5 font-semibold text-white hover:bg-[#0062C4]"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    导入 JSON 模板
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {TEXTBOOK_TEMPLATES.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="hig-hairline flex flex-col justify-between rounded-xl bg-white p-4"
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-[#EBF4FF] px-2 py-0.5 text-[10px] font-semibold text-[#005BB5]">
                          {tpl.edition}
                        </span>
                        <span className="rounded-full bg-[#F5F5F7] px-2 py-0.5 text-[10px] font-medium text-[#515154]">
                          {tpl.grade} · {tpl.events.length} 节
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold text-[#1D1D1F]">
                        {tpl.name}
                      </h3>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#6E6E73]">
                        {tpl.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onApplySchedule(
                          tpl.events.map((e) => ({ ...e })),
                          `教材模板 · ${tpl.name}`
                        );
                        setFeedback(`已一键导入「${tpl.name}」课表模板！`);
                      }}
                      className="mt-3 w-full rounded-lg bg-[#1D1D1F] py-2 text-xs font-semibold text-white transition hover:bg-[#3A3A3C]"
                    >
                      一键导入此教材模板
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "students" && (
            <div className="space-y-4">
              <div className="space-y-2">
                {students.map((stu) => {
                  const isActive = stu.id === activeStudentId;
                  return (
                    <div
                      key={stu.id}
                      className={`hig-hairline flex items-center justify-between gap-3 rounded-xl px-4 py-3 ${
                        isActive ? "border-[#0071E3] bg-[#F0F7FF]" : "bg-white"
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#1D1D1F]">
                            {stu.name}
                          </span>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-[#515154]">
                            {stu.grade} · {stu.textbookEdition}
                          </span>
                          {isActive && (
                            <span className="rounded-full bg-[#0071E3] px-2 py-0.5 text-[10px] font-semibold text-white">
                              当前使用中
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {!isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              onSwitchStudent(stu.id);
                              setFeedback(`已切换至学生档案：${stu.name}`);
                            }}
                            className="rounded-lg bg-[#0071E3] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0062C4]"
                          >
                            切换
                          </button>
                        )}
                        {stu.id !== "default" && (
                          <button
                            type="button"
                            onClick={() => onDeleteStudent(stu.id)}
                            aria-label={`删除学生 ${stu.name}`}
                            className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-1.5 text-[#DC2626] hover:bg-[#FEE2E2]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hig-hairline rounded-xl bg-[#FAFAFC] p-4">
                <h3 className="text-xs font-semibold text-[#1D1D1F]">
                  新增家庭成员 / 学生档案（独立课表、打卡与 SM-2 复盘记录）
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    placeholder="学生昵称（如：二宝 / 小明）"
                    className="hig-hairline rounded-lg bg-white px-3 py-2"
                  />
                  <select
                    value={newStudentGrade}
                    onChange={(e) => setNewStudentGrade(e.target.value)}
                    className="hig-hairline rounded-lg bg-white px-3 py-2"
                  >
                    {GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <select
                    value={newStudentEdition}
                    onChange={(e) => setNewStudentEdition(e.target.value)}
                    className="hig-hairline rounded-lg bg-white px-3 py-2"
                  >
                    {EDITIONS.map((ed) => (
                      <option key={ed} value={ed}>
                        {ed}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  disabled={!newStudentName.trim()}
                  onClick={() => {
                    onAddStudent({
                      name: newStudentName.trim(),
                      grade: newStudentGrade,
                      textbookEdition: newStudentEdition,
                    });
                    setNewStudentName("");
                    setFeedback("已创建并切换至新学生档案！");
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1D1D1F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3A3A3C] disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  新增学生并切换
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
