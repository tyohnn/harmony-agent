import { isCoordinator, type ChannelScope } from "@os-playground/agents";
import { NOTICE_BODY_LIMIT, NOTICE_TITLE_LIMIT } from "@os-playground/apps";
import { Schema } from "effect";

import { channelOfSession } from "../channel-origin";
import type { KernelConfig } from "../config";
import { postToInbox } from "../inbox";
import { roleOf, roleWith } from "./channel";
import { defineTool, type SystemTool, type ToolOutcome } from "./registry";

/**
 * 받은편지함의 시스템 도구(10c). 코디네이터가 사람에게 보고하는 길이다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「결과는 위로 흘러간다」).
 *
 * - `inbox.report`: 9단계의 받은편지함(`../inbox.ts` 의 `postToInbox`)에 글 하나를 올린다. 보낸 이는 그 세션과 그 세션을 연 배포이고,
 *   그 세션이 선 채널 · 스레드를 함께 싣는다.
 *
 * ⚠ **코디네이터(팀 코디네이터 · 프로젝트의 코디네이터)만 받는다.** 팀원은 스레드에 답하고, 사람이 알아야 할 것은 `coordinator.send` 로 코디네이터에게 전한다
 *    (10c-4). 코디네이터가 그 말과 하루의 일지를 모아 사람에게 올리는 문 하나라서 받은편지함이 팀원마다의 보고로 덮이지 않는다. 그 세션이
 *    선 채널이 있으면 그 채널의 코디네이터인지를, 없으면 어느 채널이든 코디네이터인지를 부를 때마다 다시 판정한다.
 * ⚠ **채널 · 스레드는 입력으로 받지 않는다.** 커널이 세션의 기록과 그 세션을 연 실행에서 찾는다(`channelOfSession`). 그래서 모델이
 *    엉뚱한 채널을 적을 자리가 없고, 재생이 녹취의 입력으로 처리기를 다시 불러도(`replays`) 지금의 장부의 채널을 가리킨다.
 * ⚠ 쓰는 도구라 묻지 않는 목록에 넣지 않는다. 세션의 권한 방식(자동 · 승인 요청)을 따른다.
 * ⚠ 길이의 상한(제목 80자 · 본문 1000자)은 입력의 모양에 싣지 않고 처리기가 잰다. 모양에 실으면 SDK 의 zod 가 먼저 영어로 거절해
 *    모델이 지금 길이와 줄일 길을 읽지 못한다. 상한은 칸의 설명에 적는다.
 */
const ok = (data: Readonly<Record<string, unknown>>): ToolOutcome => ({ ok: true, data });

const fail = (message: string): ToolOutcome => ({ ok: false, message });

const count = (value: number): string => value.toLocaleString("en-US");

// ⚠ 거절 글은 모델이 거의 그대로 사람에게 옮기는 화면 글이라 채널의 역할 이름(팀 채널은 팀 코디네이터, 프로젝트 채널은 코디네이터)을 쓴다.
//    어느 채널인지 모를 때는 두 역할을 함께 「코디네이터」라고 부른다
const NOT_COORDINATOR = "받은편지함 보고는 코디네이터만 할 수 있어요. 결과는 스레드에 답해 주세요.";

/** 다른 이가 코디네이터인 채널에서 부르면 위로 흘러가는 길을 알린다 */
const notHere = (scope: ChannelScope, coordinator: string | undefined): string =>
{
    return coordinator === undefined
        ? `이 채널에는 ${roleWith(scope, "이")} 없어 받은편지함에 보고할 수 없어요. 결과는 스레드에 답해 주세요.`
        : `이 채널의 ${roleWith(scope, "은")} ${coordinator} 님이에요. 결과는 스레드에 답하고, 사람이 알아야 할 것은 coordinator_send 로 ${roleOf(scope)}에게 전해 주세요.`;
};

/** 처리기가 잰 제목과 본문. 다듬은 뒤의 길이로 잰다 */
const measured = (title: string, body: string | undefined): { readonly ok: true; readonly title: string; readonly body?: string } | { readonly ok: false; readonly message: string } =>
{
    const trimmed = title.trim();
    const text = body?.trim();

    if (trimmed === "")
    {
        return { ok: false, message: "보고의 제목이 비었어요. 사람이 목록에서 읽을 한 줄을 적어 주세요." };
    }

    if (trimmed.length > NOTICE_TITLE_LIMIT)
    {
        return { ok: false, message: `제목이 길어요. 지금 ${count(trimmed.length)}자이고 ${count(NOTICE_TITLE_LIMIT)}자까지 적을 수 있어요. 한 줄로 줄여 주세요.` };
    }

    if (text !== undefined && text.length > NOTICE_BODY_LIMIT)
    {
        return { ok: false, message: `본문이 길어요. 지금 ${count(text.length)}자이고 ${count(NOTICE_BODY_LIMIT)}자까지 적을 수 있어요. 자세한 내용은 drive_write 로 채널 공간에 쓰고 본문에는 그 경로를 적어 주세요.` };
    }

    return { ok: true, title: trimmed, ...(text === undefined || text === "" ? {} : { body: text }) };
};

/** 어느 채널이든 코디네이터인가. 채널에 서지 않은 세션에서 부를 때 잰다 */
const coordinatesAny = async (instanceId: string, config: KernelConfig): Promise<boolean> =>
{
    const [teams, projects] = await Promise.all([config.store.listTeams(config.tenantId), config.store.listProjects(config.tenantId)]);

    return isCoordinator(teams, projects, { type: "instance", instanceId });
};

export const inboxReport = defineTool({
    name: "inbox.report",
    description: `코디네이터가 사람의 받은편지함에 보고를 올린다. 사람이 알아야 할 것(끝난 일의 결과 · 사람이 정해야 할 것 · 막힌 것)만 짧게 올리고, 진행 상황을 차례마다 올리지 않는다. 보낸 이는 이 에이전트이고, 이 세션이 선 채널과 스레드의 링크가 함께 붙는다. title 은 목록에서 읽을 한 줄(${NOTICE_TITLE_LIMIT}자까지), body 는 본문(${NOTICE_BODY_LIMIT}자까지)이다. 긴 내용은 drive_write 로 채널 공간에 쓰고 본문에 그 경로를 적는다. 올린 알림의 번호와 붙은 채널 · 스레드를 돌려준다.`,
    input: Schema.Struct({
        title: Schema.String.annotate({ description: `목록에서 읽을 한 줄. ${NOTICE_TITLE_LIMIT}자까지` }),
        body: Schema.optionalKey(Schema.String.annotate({ description: `본문. 무엇을 했고 무엇을 정해야 하는지. ${NOTICE_BODY_LIMIT}자까지` })),
    }),
    access: "coordinator",
    readOnly: false,
    replays: true,
    run: async (input, caller, config) =>
    {
        const origin = await channelOfSession(caller.sessionId, config);

        if (origin !== undefined && origin.info.coordinator?.instanceId !== caller.instanceId)
        {
            return fail(notHere(origin.info.scope, origin.info.coordinator?.name));
        }

        if (origin === undefined && !await coordinatesAny(caller.instanceId, config))
        {
            return fail(NOT_COORDINATOR);
        }

        const notice = measured(input.title, input.body);

        if (!notice.ok)
        {
            return fail(notice.message);
        }

        const posted = await postToInbox(
            { title: notice.title, ...(notice.body === undefined ? {} : { body: notice.body }) },
            {
                type: "session_actor",
                sessionId: caller.sessionId,
                instanceId: caller.instanceId,
                ...(origin === undefined ? {} : { channel: origin.info.scope, ...(origin.threadId === undefined ? {} : { threadId: origin.threadId }) }),
            },
            config,
        );

        return posted.ok
            ? ok({ id: posted.notification.id, title: posted.notification.title, channel: origin?.info.key ?? null, thread: origin?.threadId ?? null })
            : fail(posted.reason);
    },
});

export const INBOX_TOOLS: ReadonlyArray<SystemTool> = [inboxReport];
