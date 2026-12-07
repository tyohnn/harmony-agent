"use server";

import { refresh } from "next/cache";

import { PATCH as taskPatch, POST as taskPost } from "@/app/api/projects/[id]/tasks/route";
import type { HandleKind } from "@/lib/board";
import { TaskChanged } from "@/lib/boardApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 보드의 바꾸기(Server Action, 2026-11-23, 보드 4단계). 화면은 `useTransition` 안에서 호출하고, 끝나면 `refresh()` 로 서버가 보드와 채널을 다시 그린다.
 *
 * ⚠ **창구의 처리기를 그대로 호출한다**(`readRoute`). 인자는 브라우저가 보낸 값이라 믿지 않고 창구의 몸으로 실어 관문 · 몸의 검증 · 커널의 판정
 *    (만든 사람만 · 도메인의 `transition`) · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 실패해도 `refresh()` 를 호출한다. 409(그사이 바뀜 · 지금 상태에서 할 수 없음)는 화면이 옛 값을 그린다는 뜻이라 다시 그려야 맞는다.
 */
const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

export interface TaskDraftInput
{
    readonly title: string;
    readonly brief?: string;
    readonly parent?: string;
    readonly candidate?: string;
}

/** 작업을 만든다. 부모가 없으면 뿌리 작업이다 */
export async function createTaskAction(projectId: string, draft: TaskDraftInput): Promise<Sent<typeof TaskChanged.Type>>
{
    return done(await readRoute(TaskChanged, taskPost, paths.projectTasksApi(projectId), { method: "POST", params: { id: projectId }, body: draft }));
}

export interface TaskActInput
{
    readonly task: string;
    readonly action: HandleKind;
    /** 완료 · 실패의 결과 한 줄 */
    readonly result?: string;
    /** 막힘을 풀 때 담당자에게 가는 답 */
    readonly answer?: string;
}

/** 작업 하나에 사람의 동작 하나를 한다 */
export async function actOnTaskAction(projectId: string, act: TaskActInput): Promise<Sent<typeof TaskChanged.Type>>
{
    return done(await readRoute(TaskChanged, taskPatch, paths.projectTasksApi(projectId), { method: "PATCH", params: { id: projectId }, body: act }));
}
