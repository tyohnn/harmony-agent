import { widgetCommentsVersion } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 그 세션 댓글의 버전(2026-11-11). 셸은 보는 동안 몇 초마다 이 값만 묻고, 바뀌었을 때만 스레드 목록(`GET …/comments`)을 다시 읽는다.
 *
 * ⚠ 볼 수 없는 세션은 목록과 같이 404 다. 판정은 커널의 `widgetCommentsVersion` 이 목록과 같은 경로로 한다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const version = await widgetCommentsVersion(id, kernel);

    return version === undefined ? Response.json({ error: "이 세션의 댓글을 볼 수 없어요." }, { status: 404 }) : Response.json({ version });
});
