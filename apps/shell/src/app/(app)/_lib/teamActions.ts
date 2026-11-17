"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import type { Actor } from "@os-playground/agents";

import { PUT as leadPut } from "@/app/api/teams/[id]/lead/route";
import { DELETE as membersDelete } from "@/app/api/teams/[id]/members/route";
import { POST as teamsPost } from "@/app/api/teams/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import type { Visibility } from "@/lib/teamsApi";

import { readRoute } from "./route";

/**
 * 팀의 바꾸기(Server Action, 2026-11-12). 팀 만들기 · 팀 정보 다이얼로그의 팀원 제거 · 팀 코디네이터 정하기가 호출한다(`.claude/rules/data-fetching.md`).
 * 팀원 더하기는 입력칸의 「…에 추가할까요?」와 한 길이라 `channelActions.ts` 의 `addTeamMemberAction` 이다.
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다. 관문 · 몸의 검증 · 「전체」 팀의 409 가 창구와 한 길이다.
 * ⚠ 팀을 만들면 화면이 그 팀의 채널로 옮겨 가므로 다시 그리지 않는다. 팀원 · 팀 코디네이터는 바로 바뀌므로 끝나면 서버가 다시 그린다.
 *    실패해도 다시 그린다(그사이 팀이 바뀌었을 수 있다).
 */
const Created = Schema.Struct({ id: Schema.String });

const Ok = Schema.Unknown;

/** 팀을 만든다. 만든 사람이 첫 팀원이고 팀 공간이 함께 선다 */
export async function createTeamAction(name: string, visibility: Visibility, purpose: string): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, teamsPost, paths.teamsApi(), { method: "POST", params: {}, body: { name, visibility, purpose } });
}

/** 팀원을 뺀다 */
export async function removeTeamMemberAction(teamId: string, member: Actor): Promise<Sent<unknown>>
{
    const sent = await readRoute(Ok, membersDelete, paths.teamMembersApi(teamId), { method: "DELETE", params: { id: teamId }, body: { member } });

    refresh();

    return sent;
}

/** 팀 코디네이터를 정한다. `null` 이면 비운다 */
export async function setTeamLeadAction(teamId: string, instanceId: string | null): Promise<Sent<unknown>>
{
    const sent = await readRoute(Ok, leadPut, paths.teamLeadApi(teamId), { method: "PUT", params: { id: teamId }, body: { instanceId } });

    refresh();

    return sent;
}
