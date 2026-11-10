import { publishShare, unpublishShare } from "@os-playground/kernel";

import { bodyOf } from "../../../_lib/comments";
import { asPerson } from "../../../_lib/kernel";
import { shareResponse } from "../../../_lib/shares";

/**
 * 공유의 공개 링크(2026-11-10, 3b). `POST { confirm? }` 는 공개 링크를 켜고 열쇠를 이 답에만 싣는다(`{ share, token }`, 이미 켜져 있으면 새 열쇠로 바꾼다).
 * `DELETE` 는 끈다(`{ share }` 의 모양 그대로). 켜고 끄는 사람은 만든 사람과 조직 소유자이고 남이면 403 이다.
 *
 * ⚠ 다른 조직의 공유 · 만든 사람이 조직에서 빠진 공유는 404 다. DM · 비공개 채널의 화면은 `confirm: true` 가 없으면 409 다.
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = await bodyOf(request);

    return shareResponse(await publishShare(id, { confirm: body.confirm === true }, kernel), 201);
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;

    return shareResponse(await unpublishShare(id, kernel));
});
