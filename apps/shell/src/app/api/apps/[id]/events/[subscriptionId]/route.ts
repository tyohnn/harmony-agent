import { kernelForRow, receiveAppEvent } from "@os-playground/kernel";

/**
 * 설치한 앱의 MCP Events 콜백(8b). 앱이 Standard Webhooks 로 서명해 보낸 확인 요청과 이벤트를 받는다(`receiveAppEvent`).
 * 서명의 비밀은 그 구독을 만들 때 우리가 앱에 넘긴 것이다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 확인 요청이면 `{ challenge }` 를 그대로 돌려준다. 같은 `webhook-id` 를 이미 받았으면 `{ duplicate: true }` 다 |
 * | 202 | 배포를 실행했다. 구독하지 않은 이름이나 제어 알림(`gap` · `terminated`)은 받기만 한다 |
 * | 401 | 서명이 틀렸거나 오래되었거나, 없는 구독이거나 다른 앱의 구독이다. 어느 것인지 밝히지 않는다 |
 * | 409 | 일시 중지했거나 보관한 배포다 |
 * | 410 | 앱을 삭제했거나 배포를 실행하는 권한을 거두었거나 배포가 없다. 앱이 더 보내지 않게 한다 |
 * | 413 | 본문이 256KiB 를 넘는다(MCP Events 의 한도) |
 * | 422 | 서명은 맞지만 본문을 읽지 못했거나, 보낼 메시지가 없어 실패한 실행으로 남았다 |
 *
 * ⚠ 서명은 받은 바이트 그대로 검증한다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않는다.
 * ⚠ 사람의 쿠키 없이 들어오는 길이라 조직은 DB 의 구독이 정한다(`kernelForRow`). 없는 구독은 틀린 서명과 같은 401 이다.
 */
const MAX_BYTES = 256 * 1024;

const TOO_LARGE = { error: "본문이 너무 커요. 256KiB까지 보낼 수 있어요." };

export async function POST(request: Request, { params }: { params: Promise<{ id: string; subscriptionId: string }> }): Promise<Response>
{
    if (Number(request.headers.get("content-length") ?? "0") > MAX_BYTES)
    {
        return Response.json(TOO_LARGE, { status: 413 });
    }

    const body = await request.text();

    if (Buffer.byteLength(body, "utf8") > MAX_BYTES)
    {
        return Response.json(TOO_LARGE, { status: 413 });
    }

    const { id, subscriptionId } = await params;
    const kernel = await kernelForRow({ kind: "app_subscription", id: subscriptionId }, "app-event");
    const result = kernel === undefined
        ? { kind: "rejected" as const }
        : await receiveAppEvent(id, subscriptionId, {
            headers: { id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature") },
            body,
        }, kernel);

    switch (result.kind)
    {
        case "rejected":
            return Response.json({ error: "서명을 확인하지 못했어요. 구독할 때 받은 비밀로 다시 서명해 주세요." }, { status: 401 });
        case "challenge":
            return Response.json(result.reply);
        case "malformed":
            return Response.json({ error: "본문을 읽지 못했어요. MCP Events의 모양으로 보내 주세요." }, { status: 422 });
        case "ignored":
            return Response.json({ ignored: true }, { status: 202 });
        case "gone":
            return Response.json({ error: "이 구독은 더 받지 않아요." }, { status: 410 });
        case "inactive":
            return Response.json({ error: result.status === "paused" ? "일시 중지한 배포예요." : "보관한 배포예요." }, { status: 409 });
        case "duplicate":
            return Response.json({ duplicate: true });
        case "ran":
            return result.run.status === "failed"
                ? Response.json({ run: result.run, error: result.run.error?.message }, { status: 422 })
                : Response.json({ run: result.run }, { status: 202 });
    }
}
