import type { AgentConfig } from "@os-playground/agents";
import { EFFORTS } from "@os-playground/session";

import { ago } from "@/lib/format";

/**
 * 에이전트 화면에 서는 글의 모양. Console 처럼 모델은 「claude-opus-5-5 중간 노력」, 시각은 「15시간 전」이다.
 */
export const effortLabel = (effort: string | undefined): string =>
    effort === undefined ? "기본 노력" : `${EFFORTS.find((choice) => choice.key === effort)?.label ?? effort} 노력`;

export const modelLine = (model: AgentConfig["model"]): string => `${model.id} · ${effortLabel(model.effort)}`;

/** 「방금」 · 「15시간 전」 · 「10월 26일」. `now` 가 0 이면(그리기 전) 빈 글이다 */
export const since = (iso: string, now: number): string =>
{
    if (now === 0)
    {
        return "";
    }

    const text = ago(iso, now);

    return /[분간일]$/.test(text) ? `${text} 전` : text;
};
