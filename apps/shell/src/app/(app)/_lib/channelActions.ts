"use server";

import { Option, Schema } from "effect";
import { refresh } from "next/cache";

import type { TurnOptions } from "@os-playground/session";

import { PUT as purposePut } from "@/app/api/channels/[kind]/[id]/purpose/route";
import { POST as channelPost } from "@/app/api/channels/[kind]/[id]/route";
import { PATCH as projectPatch } from "@/app/api/projects/[id]/route";
import { POST as donePost } from "@/app/api/threads/[id]/done/route";
import { POST as replyPost } from "@/app/api/threads/[id]/messages/route";
import { Completed, Posted, Replied, type ChannelKind } from "@/lib/channelApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { ChannelPurpose } from "@/lib/projectApi";

import { readRoute } from "./route";

/**
 * 채널 화면의 바꾸기(Server Action). 화면은 `useTransition` 안에서 호출하고, 끝나면 `refresh()` 로 서버가 채널을 다시 그린다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 그래서 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 인자는 브라우저가 보낸 값이라
 *    믿지 않고 창구의 몸으로 실어, 관문(`asPerson`) · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길을 지나게 한다.
 * ⚠ 실패해도 `refresh()` 를 호출한다. 403(구성원이 아님) · 404(없어짐)는 그사이 채널이 바뀌었다는 뜻이라 다시 그려야 맞는다.
 */
const done = <A>(sent: Sent<A>): Sent<A> =>
{
    refresh();

    return sent;
};

const Ok = Schema.Unknown;

/** 브라우저가 보낸 채널의 갈래. 타입이 아니라 값으로 거른다. 모르는 갈래(걷은 팀 `team` 도, 2026-11-20)는 창구와 같은 404 다 */
const Kind = Schema.Literals(["project"]);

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

/** 프로젝트를 고정하거나 푼다(머리의 ☆) */
export async function pinProjectAction(projectId: string, pinned: boolean): Promise<Sent<unknown>>
{
    return done(await readRoute(Ok, projectPatch, paths.projectApi(projectId), { method: "PATCH", params: { id: projectId }, body: { pinned } }));
}

/**
 * 채널의 목적을 저장한다. 그 채널의 구성원(과 조직의 소유자)만 고치고, 200자를 넘으면 400 이다. 답은 저장한 뒤의 목적이다.
 *
 * ⚠ 목적 칸이 답으로 제 상태를 맞추므로 다시 그리지 않는다(채널 본문은 목적을 싣지 않는다).
 */
export async function saveChannelPurposeAction(kind: ChannelKind, id: string, purpose: string): Promise<Sent<ChannelPurpose>>
{
    const channel = kindOf(kind);

    return channel === undefined ? MISSING : readRoute(ChannelPurpose, purposePut, paths.channelPurposeApi(channel, id), { method: "PUT", params: { kind: channel, id }, body: { purpose } });
}
