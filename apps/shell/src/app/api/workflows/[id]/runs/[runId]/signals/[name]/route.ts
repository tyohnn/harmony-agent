import { kernelForRow, receiveWorkflowSignal } from "@os-playground/kernel";

/**
 * 밖에서 서명해 넣는 신호(2026-11-27). 보내는 쪽이 실행 번호와 신호 이름을 주소에 싣고 그 워크플로의 비밀로 Standard Webhooks 서명을 하면,
 * 그 실행에서 그 이름을 기다리는 가장 앞의 `ctx.waitFor(이름)` 에 본문이 값으로 들어간다(JSON 이면 읽은 값, 아니면 글, `receiveWorkflowSignal`).
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 202 | 신호를 넣었다. 들어간 자리의 번호를 준다 |
 * | 200 | 같은 `webhook-id` 를 이미 넣었다. 보낸 쪽이 다시 보내지 않게 성공으로 답한다 |
 * | 401 | 서명이 틀렸거나 오래되었거나, 비밀이 없거나, 없는 워크플로다. 어느 것인지 밝히지 않는다 |
 * | 404 | 서명은 맞지만 그 워크플로의 실행이 아니거나, 그 실행에 그 이름을 기다리는 자리가 없다 |
 * | 409 | 끝난 실행이다 |
 * | 413 | 본문이 1MB 를 넘는다 |
 *
 * ⚠ 서명은 받은 바이트 그대로 잰다. JSON 으로 읽었다가 다시 쓰면 서명이 맞지 않는다.
 * ⚠ 사람의 쿠키 없이 들어오는 길이라 조직은 DB 의 줄이 정한다(`kernelForRow`). 없는 워크플로는 틀린 서명과 같은 401 이다.
 */
const MAX_BYTES = 1024 * 1024;

const TOO_LARGE = { error: "본문이 너무 커요. 1MB까지 보낼 수 있어요." };

type Params = { params: Promise<{ id: string; runId: string; name: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response>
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

    const { id, runId, name } = await params;
    const kernel = await kernelForRow({ kind: "workflow", id }, "hook");
    const result = kernel === undefined
        ? { kind: "rejected" as const }
        : await receiveWorkflowSignal({ workflowId: id, runId, signal: name }, {
            headers: { id: request.headers.get("webhook-id"), timestamp: request.headers.get("webhook-timestamp"), signature: request.headers.get("webhook-signature") },
            body,
        }, kernel);

    switch (result.kind)
    {
        case "rejected":
            return Response.json({ error: "서명을 확인하지 못했어요. 주소와 웹훅 비밀을 확인한 뒤 다시 서명해 주세요." }, { status: 401 });
        case "missing":
            return Response.json({ error: "이 워크플로의 실행을 찾지 못했어요. 실행 번호를 확인해 주세요." }, { status: 404 });
        case "no_wait":
            return Response.json({ error: "이 실행은 지금 그 이름의 신호를 기다리지 않아요. 신호 이름을 확인해 주세요." }, { status: 404 });
        case "ended":
            return Response.json({ error: "이미 끝난 실행이에요." }, { status: 409 });
        case "duplicate":
            return Response.json({ duplicate: true });
        case "delivered":
            return Response.json({ index: result.index }, { status: 202 });
    }
}
