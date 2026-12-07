import type { Tone } from "@os-playground/blocks/tone";

import type { InstanceChoice } from "@/lib/agentsApi";

/** 고용한 에이전트의 상태 배지: 목록과 상세가 같은 말 · 같은 색을 쓴다 */
export const STATUS: Readonly<Record<InstanceChoice["status"], { readonly label: string; readonly tone: Tone }>> = {
    active: { label: "활성", tone: "success" },
    paused: { label: "일시 중지됨", tone: "warning" },
    archived: { label: "보관됨", tone: "neutral" },
};
