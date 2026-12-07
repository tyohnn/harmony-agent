"use server";

import { refresh } from "next/cache";

import type { EnvironmentDraft } from "@os-playground/agents";

import { POST as archivePost } from "@/app/api/environments/[id]/archive/route";
import { PATCH as environmentPatch } from "@/app/api/environments/[id]/route";
import { POST as environmentsPost } from "@/app/api/environments/route";
import { environmentSaveOf, EnvironmentRow, type EnvironmentSave } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { callRoute, readRoute } from "./route";

/**
 * 환경의 바꾸기(Server Action, 2026-11-12). 환경 대화 상자의 만들기 · 고치기 · 보관을 화면이 `useTransition` 안에서 호출한다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다. 비밀을 바꿀 수 있는 사람인지(403) · 검사(400 과
 *    고칠 곳) · 보관한 환경(409)의 판정이 창구와 한 길이다.
 * ⚠ 저장의 답은 고칠 곳(`issues`)까지 읽어야 해서 `readRoute` 가 아니라 답을 그대로 받아 `environmentSaveOf` 로 읽는다.
 * ⚠ 끝나면 `refresh()` 로 서버가 화면(에이전트 고용하기 · 고용한 에이전트 상세의 환경 목록과 컴퓨터)을 다시 그린다.
 */
const failed = (error: unknown): EnvironmentSave =>
{
    console.error("[shell] 환경을 저장하다가 멈췄어요", error);

    return { kind: "failed", error: "잠시 뒤 다시 해 주세요." };
};

/** 만들거나(`id` 없음) 고친다. 검사에 걸리면 고칠 곳을 돌려준다 */
export async function saveEnvironmentAction(draft: EnvironmentDraft, id?: string): Promise<EnvironmentSave>
{
    try
    {
        const response = id === undefined
            ? await callRoute(environmentsPost, paths.environmentsApi(), { method: "POST", params: {}, body: draft })
            : await callRoute(environmentPatch, paths.environmentApi(id), { method: "PATCH", params: { id }, body: draft });
        const result = environmentSaveOf(response.status, await response.json().catch(() => null));

        if (result.kind === "saved")
        {
            refresh();
        }

        return result;
    }
    catch (error)
    {
        return failed(error);
    }
}

/** 보관한다. 보관한 환경은 고칠 수 없고 새 고용한 에이전트가 선택하지 못하며, 이미 쓰는 고용한 에이전트는 그대로 실행된다 */
export async function archiveEnvironmentAction(id: string): Promise<Sent<typeof EnvironmentRow.Type>>
{
    const sent = await readRoute(EnvironmentRow, archivePost, paths.environmentArchiveApi(id), { method: "POST", params: { id } });

    refresh();

    return sent;
}
