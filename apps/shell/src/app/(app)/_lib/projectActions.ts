"use server";

import { Schema } from "effect";
import { refresh } from "next/cache";

import type { Actor } from "@os-playground/agents";

import { PUT as coordinatorPut } from "@/app/api/projects/[id]/coordinator/route";
import { POST as inviteesPost } from "@/app/api/projects/[id]/invitees/route";
import { PUT as rulesPut } from "@/app/api/projects/[id]/rules/route";
import { POST as projectsPost } from "@/app/api/projects/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { ProjectRules, type ProjectDraft } from "@/lib/teamsApi";

import { readRoute } from "./route";

/**
 * 프로젝트의 바꾸기(Server Action, 2026-11-12). 프로젝트 만들기 · 팀 채널의 「프로젝트 만들기」와 참여자 창의 코디네이터 · 초대가 호출한다
 * (`.claude/rules/data-fetching.md`). 프로젝트 고정은 `channelActions.ts` 의 `pinProjectAction` 이다.
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다. 연 팀 · 코디네이터의 판정(404 · 400)이 창구와 한 길이다.
 * ⚠ 프로젝트를 열면 화면이 그 프로젝트의 채널로 옮겨 가므로 다시 그리지 않는다. 코디네이터 · 초대는 그 자리에서 바뀌므로 끝나면 서버가 다시 그린다.
 */
const Created = Schema.Struct({ id: Schema.String });

const Ok = Schema.Unknown;

/** 프로젝트를 연다. 연 프로젝트의 번호를 돌려준다 */
export async function openProjectAction(draft: ProjectDraft): Promise<Sent<typeof Created.Type>>
{
    return readRoute(Created, projectsPost, paths.projectsApi(), { method: "POST", params: {}, body: draft });
}

/** 코디네이터를 바꾼다. 에이전트만 맡는다 */
export async function setProjectCoordinatorAction(projectId: string, coordinator: Actor): Promise<Sent<unknown>>
{
    const sent = await readRoute(Ok, coordinatorPut, paths.projectCoordinatorApi(projectId), { method: "PUT", params: { id: projectId }, body: { coordinator } });

    refresh();

    return sent;
}

/** 팀 밖의 에이전트를 초대한다 */
export async function inviteToProjectAction(projectId: string, invitee: Actor): Promise<Sent<unknown>>
{
    const sent = await readRoute(Ok, inviteesPost, paths.projectInviteesApi(projectId), { method: "POST", params: { id: projectId }, body: { invitee } });

    refresh();

    return sent;
}

/**
 * 프로젝트의 규칙을 통째로 저장한다(2026-11-18). 목적을 고칠 수 있는 사람만 고치고, 상한을 넘으면 400 이다. 답은 저장한 뒤의 규칙이다.
 *
 * ⚠ 규칙 칸이 답으로 제 상태를 맞추므로 다시 그리지 않는다(채널 본문은 규칙을 싣지 않는다).
 */
export async function saveProjectRulesAction(id: string, rules: ReadonlyArray<string>): Promise<Sent<ProjectRules>>
{
    return readRoute(ProjectRules, rulesPut, paths.projectRulesApi(id), { method: "PUT", params: { id }, body: { rules } });
}
