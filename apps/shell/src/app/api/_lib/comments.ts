import type { CommentOutcome } from "@os-playground/kernel";

/**
 * 화면 댓글 창구들이 함께 쓰는 답. 커널의 결과를 HTTP 로 옮긴다.
 *
 * ⚠ 볼 수 없는 세션 · 남의 조직의 스레드는 항상 404 다(`missing`). 거부와 부재를 구분하지 않는다. 남의 댓글을 고치거나 남의 스레드를 삭제하면 403 이다.
 */
export const commentResponse = <T>(outcome: CommentOutcome<T>, status = 200): Response =>
{
    if (outcome.ok)
    {
        return outcome.value === true ? new Response(null, { status: 204 }) : Response.json(outcome.value, { status });
    }

    switch (outcome.reason)
    {
        case "missing":
            return Response.json({ error: "댓글을 찾을 수 없어요. 새로고침해 주세요." }, { status: 404 });
        case "forbidden":
            return Response.json({ error: outcome.message ?? "이 댓글을 쓴 사람만 할 수 있어요." }, { status: 403 });
        case "invalid":
            return Response.json({ error: outcome.message ?? "댓글을 확인해 주세요." }, { status: 400 });
    }
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 본문을 JSON 으로 읽는다. 읽지 못하면 빈 객체다 */
export const bodyOf = async (request: Request): Promise<Readonly<Record<string, unknown>>> =>
{
    const body: unknown = await request.json().catch(() => null);

    return isRecord(body) ? body : {};
};
