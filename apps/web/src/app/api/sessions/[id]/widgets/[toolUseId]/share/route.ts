import { myWidgetShare, shareWidget } from "@os-playground/kernel";

import { bodyOf } from "../../../../../_lib/comments";
import { asPerson } from "../../../../../_lib/kernel";
import { shareResponse } from "../../../../../_lib/shares";

/**
 * 세션 안의 앱 화면 하나의 공유(2026-11-10, 3a). `GET` 은 호출한 사람이 그 화면을 공유했으면 그 공유(`{ share }`, 없으면 `null`),
 * `POST { confirm? }` 는 그 화면을 조직에 공유한다(같은 사람이 다시 보내면 번호는 그대로 두고 복사본만 지금 모습으로 바뀐다).
 *
 * ⚠ 볼 수 없는 세션 · 그 세션에 없는 화면은 404 다. DM · 비공개 채널의 화면은 `confirm: true` 가 없으면 409 다.
 */
type Params = { params: Promise<{ id: string; toolUseId: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, toolUseId } = await params;

    return Response.json({ share: (await myWidgetShare(id, toolUseId, kernel)) ?? null });
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, toolUseId } = await params;
    const body = await bodyOf(request);

    return shareResponse(await shareWidget(id, toolUseId, { confirm: body.confirm === true }, kernel), 201);
});
