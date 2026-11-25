import type { TaskRefusal } from "@os-playground/kernel";

/**
 * 보드 창구(`/api/projects/[id]/tasks`)의 거절을 사람이 읽는 글로 옮긴다(2026-11-23, 보드 4단계 리뷰). 화면의 작업 머리 · 만들기 창이 이 글을 그대로 보인다.
 *
 * ⚠ 이유마다 글을 나누고 할 일을 먼저 말한다. 사람은 프로젝트를 다루는 한 명이라 담당 후보 · 동시 진행 수의 거절은 에이전트에게만 서지만 글은 둔다.
 * ⚠ 에이전트의 작업 도구가 쓰는 글(`taskRefusalText`)은 모델이 읽어 `task_list` 를 가리키므로 따로 둔다.
 */
const REFUSALS: Readonly<Record<TaskRefusal, string>> = {
    open_children: "하위 작업을 먼저 끝내거나 취소해 주세요. 끝나지 않은 하위 작업이 있어요.",
    result_missing: "결과를 한 줄로 적어 주세요.",
    result_multiline: "결과는 한 줄로 적어 주세요.",
    reason_missing: "막는 이유를 적어 주세요.",
    too_long: "글을 줄여서 다시 해 주세요. 제목 · 브리프 · 결과가 너무 길어요.",
    wrong_status: "새로고침한 뒤 다시 해 주세요. 지금 작업 상태에서는 할 수 없어요.",
    forbidden: "프로젝트를 만든 사람만 할 수 있어요.",
    waiting: "앞선 작업이 끝난 뒤 담당해 주세요.",
    candidate: "담당 후보로 정한 에이전트만 담당할 수 있어요.",
    busy: "진행 중인 작업 하나를 끝낸 뒤 담당해 주세요.",
    parent_missing: "상위 작업을 다시 골라 주세요. 그 작업을 찾지 못했어요.",
    too_deep: "더 위의 작업 아래에 만들어 주세요. 작업은 4단계까지예요.",
    too_many_children: "다른 상위 작업 아래에 만들어 주세요. 하위 작업은 15개까지예요.",
    too_many_tasks: "프로젝트 하나의 작업은 300개까지예요.",
    foreign_need: "같은 프로젝트의 작업만 앞선 작업으로 고를 수 있어요.",
    cycle: "앞선 작업을 다시 골라 주세요. 서로를 기다리게 돼요.",
    candidate_missing: "담당 후보를 이 프로젝트의 에이전트 가운데서 골라 주세요.",
    thread_missing: "이 프로젝트의 스레드만 작업으로 올릴 수 있어요.",
    thread_taken: "다른 스레드를 골라 주세요. 그 스레드는 이미 다른 작업의 스레드예요.",
    thread_closed: "새 작업으로 만들어 주세요. 끝난 스레드는 작업으로 올릴 수 없어요.",
};

const isRefusal = (reason: string): reason is TaskRefusal => Object.hasOwn(REFUSALS, reason);

/** 거절의 글. 모르는 이유면 영문 코드를 싣지 않고 다시 해 보라고만 한다 */
export const boardRefusalText = (reason: string): string => (isRefusal(reason) ? REFUSALS[reason] : "새로고침한 뒤 다시 해 주세요.");

/** 거절의 답(409). 화면이 갈래를 고를 수 있게 이유(`reason`)를 함께 싣는다 */
export const boardRefusalResponse = (reason: string): Response => Response.json({ error: boardRefusalText(reason), reason }, { status: 409 });
