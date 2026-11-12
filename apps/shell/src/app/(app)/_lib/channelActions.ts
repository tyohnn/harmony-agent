"use server";

import { Option, Schema } from "effect";
import { refresh } from "next/cache";

import type { TurnOptions } from "@os-playground/session";

import { POST as joinPost } from "@/app/api/channels/[kind]/[id]/join/route";
import { PUT as purposePut } from "@/app/api/channels/[kind]/[id]/purpose/route";
import { PUT as togglesPut } from "@/app/api/channels/[kind]/[id]/toggles/route";
import { DELETE as planDelete, PATCH as planPatch, POST as planPost } from "@/app/api/channels/[kind]/[id]/plan/route";
import { POST as channelPost } from "@/app/api/channels/[kind]/[id]/route";
import { PATCH as projectPatch } from "@/app/api/projects/[id]/route";
import { POST as membersPost } from "@/app/api/teams/[id]/members/route";
import { POST as donePost } from "@/app/api/threads/[id]/done/route";
import { POST as replyPost } from "@/app/api/threads/[id]/messages/route";
import { ChannelPlan, Completed, Posted, Replied, Standing, type ChannelKind, type PlanItem } from "@/lib/channelApi";
import { ChannelPurpose } from "@/lib/teamsApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 채널 화면의 바꾸기(Server Action). 화면은 `useTransition` 안에서 부르고, 끝나면 `refresh()` 로 서버가 채널을 다시 그린다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 그래서 커널을 바로 부르지 않고 창구의 처리기를 그대로 부른다(`readRoute`). 인자는 브라우저가 보낸 값이라
 *    믿지 않고 창구의 몸으로 실어, 관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 실패해도 `refresh()` 를 부른다. 403(구성원이 아님) · 404(없어짐)는 그사이 채널이 바뀌었다는 뜻이라 다시 그려야 맞는다.
 */
const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

const Ok = Schema.Unknown;

/** 브라우저가 보낸 채널의 갈래. 타입이 아니라 값으로 거른다. 모르는 갈래는 창구와 같은 404 다 */
const Kind = Schema.Literals(["team", "project"]);

const MISSING: Sent<never> = { ok: false, status: 404, error: "채널이 없어요." };

const kindOf = (kind: unknown): ChannelKind | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(Kind)(kind));

const turn = (options: TurnOptions | undefined): { readonly options?: TurnOptions } => (options === undefined ? {} : { options });

/** 본문에 말을 남긴다. 받는 이가 그 메시지 아래 스레드로 받으면 `sessionId` 가 온다 */
export async function postToChannelAction(kind: ChannelKind, id: string, text: string, options?: TurnOptions): Promise<Sent<typeof Posted.Type>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : done(await readRoute(Posted, channelPost, paths.channelApi(channel, id), { method: "POST", params: { kind: channel, id }, body: { text, ...turn(options) } }));
}

/** 스레드(뿌리 메시지)에 답한다 */
export async function replyInThreadAction(messageId: string, text: string, options?: TurnOptions): Promise<Sent<typeof Replied.Type>>
{
    return done(await readRoute(Replied, replyPost, paths.threadMessagesApi(messageId), { method: "POST", params: { id: messageId }, body: { text, ...turn(options) } }));
}

/** 사람의 「완료하기」. 스레드를 끝낸다 */
export async function completeThreadAction(messageId: string): Promise<Sent<typeof Completed.Type>>
{
    return done(await readRoute(Completed, donePost, paths.threadDoneApi(messageId), { method: "POST", params: { id: messageId }, body: {} }));
}

/** 공개 채널에 들어온다 */
export async function joinChannelAction(kind: ChannelKind, id: string): Promise<Sent<typeof Standing.Type>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : done(await readRoute(Standing, joinPost, paths.channelJoinApi(channel, id), { method: "POST", params: { kind: channel, id }, body: {} }));
}

/** 채널에 없는 에이전트를 팀원으로 더한다(입력칸의 「…에 추가할까요?」) */
export async function addTeamAgentAction(teamId: string, instanceId: string): Promise<Sent<unknown>>
{
    return done(await readRoute(Ok, membersPost, paths.teamMembersApi(teamId), { method: "POST", params: { id: teamId }, body: { member: { type: "instance", instanceId } } }));
}

/** 프로젝트를 고정하거나 푼다(머리의 ☆) */
export async function pinProjectAction(projectId: string, pinned: boolean): Promise<Sent<unknown>>
{
    return done(await readRoute(Ok, projectPatch, paths.projectApi(projectId), { method: "PATCH", params: { id: projectId }, body: { pinned } }));
}

/** 「계획」 탭에 작업을 더한다. 답은 고친 뒤의 계획이다 */
export async function addPlanItemAction(kind: ChannelKind, id: string, title: string): Promise<Sent<ChannelPlan>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : done(await readRoute(ChannelPlan, planPost, paths.channelPlanApi(channel, id), { method: "POST", params: { kind: channel, id }, body: { title } }));
}

/** 「계획」 탭의 작업 하나를 고친다(제목 · 상태) */
export async function updatePlanItemAction(kind: ChannelKind, id: string, change: { readonly id: string; readonly title?: string; readonly status?: PlanItem["status"] }): Promise<Sent<ChannelPlan>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : done(await readRoute(ChannelPlan, planPatch, paths.channelPlanApi(channel, id), { method: "PATCH", params: { kind: channel, id }, body: change }));
}

/** 「계획」 탭의 작업 하나를 지운다 */
export async function removePlanItemAction(kind: ChannelKind, id: string, itemId: string): Promise<Sent<ChannelPlan>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : done(await readRoute(ChannelPlan, planDelete, paths.channelPlanApi(channel, id), { method: "DELETE", params: { kind: channel, id }, body: { id: itemId } }));
}

/** 채널의 목적을 고친다(팀 정보 · 프로젝트 설정의 「목적 저장」) */
export async function saveChannelPurposeAction(kind: ChannelKind, id: string, purpose: string): Promise<Sent<ChannelPurpose>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : done(await readRoute(ChannelPurpose, purposePut, paths.channelPurposeApi(channel, id), { method: "PUT", params: { kind: channel, id }, body: { purpose } }));
}

/** 채널에서 커넥터 · 스킬 하나를 켜거나 끈다(팀 정보의 설정 · 프로젝트의 「연결」 창). 갈래와 번호는 창구가 몸으로 다시 확인한다 */
export async function saveChannelToggleAction(kind: ChannelKind, id: string, item: { readonly kind: unknown; readonly id: unknown }, on: boolean): Promise<Sent<unknown>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : done(await readRoute(Ok, togglesPut, paths.channelTogglesApi(channel, id), { method: "PUT", params: { kind: channel, id }, body: { kind: item.kind, id: item.id, on } }));
}
