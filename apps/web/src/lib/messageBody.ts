import { Option, Schema } from "effect";

import { Mention, TurnOptions } from "@os-playground/session";
import type { OutgoingMessage } from "@os-playground/kernel";

/**
 * 창이 보내는 말의 모양. 새 세션과 이어 말하기가 같은 모양을 쓴다.
 *
 * ⚠ 첨부는 base64 로 함께 온다. 파일 하나는 20MB 를 넘지 못한다(창이 먼저 막는다).
 */
export const MessageBody = Schema.Struct({
    text: Schema.String,
    options: Schema.optionalKey(TurnOptions),
    uploads: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String, mediaType: Schema.String, data: Schema.String }))),
    excerpts: Schema.optionalKey(Schema.Array(Schema.String)),
    /** `@` 로 선택한 파일 · 채널 · 앱. 녹화의 말과 같은 모양으로 받아 이벤트에 남기고, 커널은 턴에 싣지 않는다(DM 과 함께 걷었다, 2026-11-17) */
    mentions: Schema.optionalKey(Schema.Array(Mention)),
    projectId: Schema.optionalKey(Schema.String),
    /** 인스턴스로 열 때 그 인스턴스. 그 에이전트 정의의 지금 버전을 세션에 고정한다 */
    instanceId: Schema.optionalKey(Schema.String),
});

export type MessageBody = typeof MessageBody.Type;

export const readMessage = async (request: Request): Promise<MessageBody | undefined> =>
{
    const body = Schema.decodeUnknownOption(MessageBody)(await request.json().catch(() => null));

    return Option.isSome(body) && (body.value.text.trim() !== "" || (body.value.uploads?.length ?? 0) > 0) ? body.value : undefined;
};

export const toOutgoing = (body: MessageBody): OutgoingMessage => ({
    text: body.text.trim(),
    ...(body.options === undefined ? {} : { options: body.options }),
    ...(body.uploads === undefined ? {} : { uploads: body.uploads }),
    ...(body.excerpts === undefined ? {} : { excerpts: body.excerpts }),
    ...(body.mentions === undefined || body.mentions.length === 0 ? {} : { mentions: body.mentions }),
});
