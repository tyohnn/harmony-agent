import { kernelForRow, receiveHook } from "@os-playground/kernel";


/**
 * 배포를 실행하는 들어오는 웹훅. Standard Webhooks 서명(`webhook-id` · `webhook-timestamp` · `webhook-signature`)을 배포의 비밀로
 * 확인하고, 맞으면 본문을 첨부한 말로 새 세션을 열거나 마지막 세션에 이어 말한다(`receiveHook`).
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 202 | 실행했다. 실행과 연 세션의 번호를 준다 |
 * | 200 | 같은 `webhook-id` 를 이미 받았다. 보낸 쪽이 다시 보내지 않게 성공으로 답한다 |
 * | 401 | 서명이 틀렸거나 오래되었거나, 비밀이 없거나, 없는 배포다. 어느 것인지 밝히지 않는다 |
 * | 409 | 일시 중지했거나 보관한 배포다 |
 * | 413 | 본문이 1MB 를 넘는다 |
 * | 422 | 보낼 메시지가 없다(본문의 `message` 도 초기 메시지도 없다). 실패한 실행으로 남는다 |
 *
 * ⚠ 서명은 받은 바이트 그대로 검증한다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않는다.
 * ⚠ 사람의 쿠키 없이 들어오는 길이라 조직은 DB 의 배포가 정한다(`kernelForRow`). 없는 배포는 틀린 서명과 같은 401 이다.
 */
const MAX_BYTES = 1024 * 1024;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    if (Number(request.headers.get("content-length") ?? "0") > MAX_BYTES)
    {
        return Response.json({ error: "본문이 너무 커요. 1MB까지 보낼 수 있어요." }, { status: 413 });
    }

    const body = await request.text();

    if (Buffer.byteLength(body, "utf8") > MAX_BYTES)
    {
        return Response.json({ error: "본문이 너무 커요. 1MB까지 보낼 수 있어요." }, { status: 413 });
    }

    const { id } = await params;
    const kernel = await kernelForRow({ kind: "deployment", id }, "hook");
    const result = kernel === undefined
        ? { kind: "rejected" as const }
        : await receiveHook(id, {
            headers: { id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature") },
            body,
        }, kernel);

    switch (result.kind)
    {
        case "rejected":
            return Response.json({ error: "서명을 확인하지 못했어요. 배포의 웹훅 비밀로 다시 서명해 주세요." }, { status: 401 });
        case "inactive":
            return Response.json({ error: result.status === "paused" ? "일시 중지한 배포예요. 다시 시작한 뒤 보내 주세요." : "보관한 배포예요." }, { status: 409 });
        case "duplicate":
            return Response.json({ duplicate: true });
        case "ran":
            return result.run.status === "failed"
                ? Response.json({ run: result.run, error: result.run.error?.message }, { status: 422 })
                : Response.json({ run: result.run }, { status: 202 });
    }
}
