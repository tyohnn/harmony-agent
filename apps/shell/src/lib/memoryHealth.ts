import type { HealthIssue, MemoryStatus } from "@os-playground/agents";

/**
 * 메모리 탭의 말(2026-11-06). 건강도의 제안과 파일의 상태 표시를 해요체로 고른다. 점수와 제안은 도메인의 `memoryHealth` 가 낸다.
 */
export const healthLabel = (issue: HealthIssue): string =>
{
    switch (issue.kind)
    {
        case "no_index":
            return "핵심 메모리(MEMORY.md)가 아직 없어요.";
        case "contested":
            return `맞지 않는 내용이 ${issue.paths.length}곳 있어요. 어느 쪽을 남길지 골라 주세요.`;
        case "stale":
            return `90일 넘게 읽거나 고치지 않은 파일이 ${issue.paths.length}개 있어요.`;
        case "no_description":
            return `설명이 없는 파일이 ${issue.paths.length}개 있어요. 설명이 있어야 에이전트가 언제 읽을지 알아요.`;
        case "broken_link":
            return `MEMORY.md 가 가리키는 파일을 찾지 못했어요: ${issue.names.join(", ")}`;
        case "orphan":
            return `MEMORY.md 가 가리키지 않는 파일이 ${issue.paths.length}개 있어요.`;
        case "overflow":
            return `파일이 많아 ${issue.count}개는 대화에 싣지 못해요.`;
    }
};

const STATUS = { contested: "충돌", stale: "낡음", deprecated: "폐기", archived: "보관" } as const;

/** 목록의 표시. 지금 파일은 고정했을 때만 「고정」이 서고, 그 밖의 상태는 그 이름이다 */
export const statusLabel = (status: MemoryStatus, pinned: boolean): string | undefined => (status === "active" ? (pinned ? "고정" : undefined) : STATUS[status]);

/** 점수의 한마디 */
export const healthTone = (score: number): string => (score >= 80 ? "좋아요" : score >= 50 ? "보통이에요" : "손볼 때예요");
