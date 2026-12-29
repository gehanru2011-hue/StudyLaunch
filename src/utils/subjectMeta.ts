import type { EventCategory, StudyEvent, StudySubject } from "../types/study.js";

export interface SubjectVisual {
  emoji: string;
  label: string;
  accentBorder: string;
  badgeBg: string;
  badgeText: string;
  dotColor: string;
}

const SUBJECT_MAP: Record<StudySubject, SubjectVisual> = {
  数学: {
    emoji: "📘",
    label: "数学",
    accentBorder: "border-l-[#0071E3]",
    badgeBg: "bg-[#EBF4FF]",
    badgeText: "text-[#005BB5]",
    dotColor: "bg-[#0071E3]",
  },
  化学: {
    emoji: "🧪",
    label: "化学",
    accentBorder: "border-l-[#10B981]",
    badgeBg: "bg-[#ECFDF5]",
    badgeText: "text-[#047857]",
    dotColor: "bg-[#10B981]",
  },
  地理: {
    emoji: "🗺️",
    label: "地理",
    accentBorder: "border-l-[#0EA5E9]",
    badgeBg: "bg-[#F0F9FF]",
    badgeText: "text-[#0369A1]",
    dotColor: "bg-[#0EA5E9]",
  },
  物理: {
    emoji: "⚡",
    label: "物理",
    accentBorder: "border-l-[#F59E0B]",
    badgeBg: "bg-[#FFFBEB]",
    badgeText: "text-[#B45309]",
    dotColor: "bg-[#F59E0B]",
  },
  英语: {
    emoji: "🔤",
    label: "英语",
    accentBorder: "border-l-[#8B5CF6]",
    badgeBg: "bg-[#F5F3FF]",
    badgeText: "text-[#6D28D9]",
    dotColor: "bg-[#8B5CF6]",
  },
  语文: {
    emoji: "📜",
    label: "语文",
    accentBorder: "border-l-[#EC4899]",
    badgeBg: "bg-[#FDF2F8]",
    badgeText: "text-[#BE185D]",
    dotColor: "bg-[#EC4899]",
  },
  政治: {
    emoji: "📖",
    label: "政治",
    accentBorder: "border-l-[#D97706]",
    badgeBg: "bg-[#FEF3C7]",
    badgeText: "text-[#92400E]",
    dotColor: "bg-[#D97706]",
  },
  历史: {
    emoji: "📖",
    label: "历史",
    accentBorder: "border-l-[#B45309]",
    badgeBg: "bg-[#FEF3C7]",
    badgeText: "text-[#92400E]",
    dotColor: "bg-[#B45309]",
  },
  综合: {
    emoji: "📚",
    label: "综合",
    accentBorder: "border-l-[#6366F1]",
    badgeBg: "bg-[#EEF2FF]",
    badgeText: "text-[#4338CA]",
    dotColor: "bg-[#6366F1]",
  },
  其他: {
    emoji: "📌",
    label: "其他",
    accentBorder: "border-l-[#64748B]",
    badgeBg: "bg-[#F1F5F9]",
    badgeText: "text-[#334155]",
    dotColor: "bg-[#64748B]",
  },
};

export function getEventVisual(event: StudyEvent): SubjectVisual {
  if (event.category === "special") {
    return {
      emoji: "🚀",
      label: "特殊活动",
      accentBorder: "border-l-[#4F46E5]",
      badgeBg: "bg-[#EEF2FF]",
      badgeText: "text-[#3730A3]",
      dotColor: "bg-[#4F46E5]",
    };
  }
  if (event.category === "review") {
    return {
      emoji: "🟢",
      label: "消化日复盘",
      accentBorder: "border-l-[#16A34A]",
      badgeBg: "bg-[#F0FDF4]",
      badgeText: "text-[#15803D]",
      dotColor: "bg-[#16A34A]",
    };
  }
  if (event.category === "practice") {
    const isNight = event.title.includes("晚间");
    return {
      emoji: isNight ? "🎯" : "✍️",
      label: isNight ? "晚间强化" : "习题巩固",
      accentBorder: "border-l-[#F97316]",
      badgeBg: "bg-[#FFF7ED]",
      badgeText: "text-[#C2410C]",
      dotColor: "bg-[#F97316]",
    };
  }
  return SUBJECT_MAP[event.subject] || SUBJECT_MAP["综合"];
}

export function getCategoryLabel(category: EventCategory): string {
  switch (category) {
    case "study":
      return "学科课";
    case "practice":
      return "习题强化";
    case "review":
      return "消化复盘";
    case "special":
      return "特殊活动";
    case "routine":
      return "日常作息";
  }
}
