import type { Tone } from "@os-playground/blocks/tone";

import type { DeploymentRunRow } from "@/lib/agentsApi";

/**
 * 배포된 에이전트 상세 › 실행 기록 표의 순수 규칙: 번호 · 실행 계기과 결과의 말 · 조건으로 거르기.
 *
 * ⚠ 실행의 결과는 실행이 세션을 열었는지다(`started` 열리는 중 · `succeeded` 열림 · `failed` 못 엶). 세션이 그 뒤 어떻게 됐는지는 「세션 상태」 칸이 따로 보인다.
 */
export type TriggerFilter = "all" | "schedule" | "webhook" | "manual" | "app";

export type ResultFilter = "all" | DeploymentRunRow["status"];

export const TRIGGER_CHOICES: ReadonlyArray<{ readonly value: TriggerFilter; readonly label: string }> = [
    { value: "all", label: "전체" },
    { value: "schedule", label: "스케줄러" },
    { value: "webhook", label: "웹훅" },
    { value: "manual", label: "수동" },
    { value: "app", label: "앱" },
];

export const RESULT_CHOICES: ReadonlyArray<{ readonly value: ResultFilter; readonly label: string }> = [
    { value: "all", label: "전체" },
    { value: "succeeded", label: "성공" },
    { value: "started", label: "여는 중" },
    { value: "failed", label: "실패" },
];

export const RESULT: Readonly<Record<DeploymentRunRow["status"], { readonly label: string; readonly tone: Tone }>> = {
    succeeded: { label: "성공", tone: "success" },
    started: { label: "여는 중", tone: "info" },
    failed: { label: "실패", tone: "danger" },
};

/** 화면에 보이는 실행 번호. DB 의 번호(UUID)에서 하이픈을 걷고 24자만 남겨 `drun_` 을 붙인다 */
export const runDisplayId = (id: string): string => `drun_${id.replace(/-/g, "").slice(0, 24)}`;

export interface RunFilters
{
    readonly query: string;
    readonly trigger: TriggerFilter;
    readonly result: ResultFilter;
}

/** 앱 이벤트나 앱이 요청한 실행가 실행한 실행은 「앱」이다. 그 밖은 실행한 길(`trigger`) 그대로다 */
const triggerOf = (run: DeploymentRunRow): Exclude<TriggerFilter, "all"> => (run.source === undefined ? run.trigger : "app");

/** 번호(보이는 번호나 DB 의 번호)가 정확히 같은 실행만 찾고, 실행 계기과 결과로 좁힌다. 빈 검색어는 모두 맞는다 */
export const filterRuns = <T extends DeploymentRunRow>(runs: ReadonlyArray<T>, filters: RunFilters): ReadonlyArray<T> =>
{
    const needle = filters.query.trim();

    return runs.filter((run) =>
        (needle === "" || needle === run.id || needle === runDisplayId(run.id))
        && (filters.trigger === "all" || triggerOf(run) === filters.trigger)
        && (filters.result === "all" || run.status === filters.result));
};
