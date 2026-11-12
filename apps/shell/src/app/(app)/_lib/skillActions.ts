"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { DELETE as skillDelete } from "@/app/api/skills/[id]/route";
import { POST as reviewPost } from "@/app/api/skill-listings/review/[id]/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 스킬 화면들의 바꾸기(Server Action, 2026-11-12). 보관 · 심사 게시와 거절 · 스토어에 올리기와 거두기 · 만들기 · 버전 올리기 · 버전 승인과 거절 ·
 * 스토어의 스킬 추가가 `useTransition` 안에서 부른다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 부르지 않고 창구의 처리기를 그대로 부른다(`readRoute`). 관문 · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길이다.
 * ⚠ 그 자리에서 바뀌는 것은 `refresh()` 로 서버가 화면을 다시 그린다. 실패해도 다시 그린다(그사이 다른 창에서 바뀌었을 수 있다).
 *    다른 화면으로 옮겨 가는 것(만들기 · 스토어의 추가, 상세에서의 보관)은 성공하면 다시 그리지 않고 화면이 `router.push` 한다.
 * ⚠ 글 하나(JSON)만 액션으로 보낸다. 폴더(multipart)는 바이트 몸이 액션의 몸 한도를 넘을 수 있어 브라우저가 창구를 그대로 부른다(`lib/skillsApi.ts`).
 */
/** 스킬을 보관한다. `leaving` 이면 성공한 뒤 화면이 목록으로 옮겨 가므로 다시 그리지 않는다 */
export async function archiveSkillAction(id: string, leaving: boolean): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, skillDelete, paths.skillApi(id), { method: "DELETE", params: { id } });

    if (!(leaving && sent.ok))
    {
        refresh();
    }

    return sent;
}

/** 심사 대기의 줄을 게시하거나 거절한다. 거절에는 까닭을 싣는다 */
export async function decideListingAction(id: string, status: "published" | "rejected", reason: string | undefined): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, reviewPost, paths.skillReviewDecisionApi(id), { method: "POST", params: { id }, body: { status, ...(reason === undefined ? {} : { reason }) } });

    refresh();

    return sent;
}
