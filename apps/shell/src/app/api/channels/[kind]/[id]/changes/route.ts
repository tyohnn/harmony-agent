import { channelTopic } from "@os-playground/agents";

import { channelScopeOf } from "../../../../_lib/channels";
import { channelSnapshot, type ChannelKind } from "../../../../_lib/channelSnapshot";
import { callerFor, changeStream } from "../../../../_lib/changeStream";
import { asPerson } from "../../../../_lib/kernel";

/**
 * 채널이 바뀌었다는 신호(SSE). 지문은 채널 · 파일 · 계획 창구의 답으로 짓는다(`channelSnapshot`). 흐름의 규칙은 `_lib/changeStream.ts` 다.
 * 지켜보는 토픽은 그 채널(`channel:<종류>:<번호>`) 하나라 다른 채널의 글로는 지문을 다시 짓지 않는다.
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ kind: string; id: string }> }, kernel): Promise<Response> =>
{
    const { kind, id } = await params;

    const scope = channelScopeOf(kind, id);

    if (scope === undefined)
    {
        return Response.json({ error: "채널이 없어요." }, { status: 404 });
    }

    const channel: ChannelKind = kind === "team" ? "team" : "project";
    const call = callerFor(request);

    return changeStream(request, kernel, `${kind}:${id}`, [channelTopic(scope)], async () => (await channelSnapshot(call, channel, id)).digest);
});
