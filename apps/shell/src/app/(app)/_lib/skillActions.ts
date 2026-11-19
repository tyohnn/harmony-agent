"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import { DELETE as skillDelete, POST as versionPost } from "@/app/api/skills/[id]/route";
import { DELETE as listingDelete } from "@/app/api/skill-listings/[id]/route";
import { POST as reviewPost } from "@/app/api/skill-listings/review/[id]/route";
import { POST as publishPost } from "@/app/api/skills/[id]/publish/route";
import { POST as decidePost } from "@/app/api/skills/[id]/versions/[version]/route";
import { POST as skillsPost } from "@/app/api/skills/route";
import { POST as addPost } from "@/app/api/store/skills/[id]/add/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { SkillRow } from "@/lib/skillsApi";

import { readRoute } from "./route";

/**
 * 스킬 화면들의 바꾸기(Server Action, 2026-11-12). 보관 · 심사 게시와 거절 · 스토어에 업로드와 거두기 · 만들기 · 버전 업로드 · 버전 승인과 거절 ·
 * 스토어의 스킬 추가가 `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 관문 · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길이다.
 * ⚠ 그 자리에서 바뀌는 것은 `refresh()` 로 서버가 화면을 다시 그린다. 실패해도 다시 그린다(그사이 다른 창에서 바뀌었을 수 있다).
 *    다른 화면으로 옮겨 가는 것(만들기 · 스토어의 추가, 상세에서의 보관)은 성공하면 다시 그리지 않고 화면이 `router.push` 한다.
 * ⚠ 글 하나(JSON)만 액션으로 보낸다. 폴더(multipart)는 바이트 몸이 액션의 몸 한도를 넘을 수 있어 브라우저가 창구를 그대로 호출한다(`lib/skillsApi.ts`).
 */
const Added = Schema.Struct({ skillId: Schema.String, appId: Schema.String });
const Made = Schema.Struct({ id: Schema.String, status: Schema.String });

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

/** 심사 대기의 줄을 게시하거나 거절한다. 거절에는 이유를 싣는다 */
export async function decideListingAction(id: string, status: "published" | "rejected", reason: string | undefined): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, reviewPost, paths.skillReviewDecisionApi(id), { method: "POST", params: { id }, body: { status, ...(reason === undefined ? {} : { reason }) } });

    refresh();

    return sent;
}

/** 글 하나로 새 버전을 올린다 */
export async function addSkillVersionAction(id: string, content: string): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, versionPost, paths.skillApi(id), { method: "POST", params: { id }, body: { content } });

    refresh();

    return sent;
}

/** 제안된 버전을 승인하거나 거절한다 */
export async function decideSkillVersionAction(id: string, version: number, decision: "approved" | "rejected"): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, decidePost, paths.skillVersionApi(id, version), { method: "POST", params: { id, version: String(version) }, body: { decision } });

    refresh();

    return sent;
}

/** 지금 버전을 스토어의 심사 줄로 올린다 */
export async function publishSkillAction(id: string, categories: ReadonlyArray<string>): Promise<Sent<unknown>>
{
    const sent = await readRoute(Made, publishPost, paths.skillPublishApi(id), { method: "POST", params: { id }, body: { categories } });

    refresh();

    return sent;
}

/** 스토어에 업로드한 줄을 거둔다 */
export async function withdrawListingAction(id: string): Promise<Sent<unknown>>
{
    const sent = await readRoute(Schema.Unknown, listingDelete, paths.skillListingApi(id), { method: "DELETE", params: { id } });

    refresh();

    return sent;
}

/** 글(`SKILL.md`) 하나로 스킬을 만든다. 만든 뒤 화면이 그 스킬로 옮겨 간다 */
export async function createSkillAction(name: string, content: string, appId?: string): Promise<Sent<SkillRow>>
{
    return readRoute(SkillRow, skillsPost, paths.skillsApi(), { method: "POST", params: {}, body: appId === undefined ? { name, content } : { name, content, appId } });
}

/** 스토어의 독립 스킬을 이 조직의 스킬로 복사한다. 성공하면 화면이 그 스킬로 옮겨 간다 */
export async function addStoreSkillAction(id: string): Promise<Sent<typeof Added.Type>>
{
    return readRoute(Added, addPost, paths.storeSkillAddApi(id), { method: "POST", params: { id } });
}
