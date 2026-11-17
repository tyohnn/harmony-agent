// node:http 의 요청을 웹 표준 처리기(`(request: Request) => Promise<Response>`)에 넘기는 다리. MCP SDK 2.x 의 `createMcpHandler` 가
// 그 모양이라서 둔다. 프레임워크 어댑터(`@modelcontextprotocol/node`)를 들이지 않으려고 본보기 앱이 직접 옮긴다.

/** 몸이 JSON 이면 읽은 값이고, 아니면 `undefined` 다. 잘못된 몸에 오류로 답하는 일은 처리기가 맡는다 */
export const parseJson = (text) =>
{
    try
    {
        return text === "" ? undefined : JSON.parse(text);
    }
    catch
    {
        return undefined;
    }
};

const webHeaders = (incoming) =>
{
    const headers = new Headers();

    for (const [name, value] of Object.entries(incoming))
    {
        for (const one of Array.isArray(value) ? value : [value])
        {
            if (one !== undefined)
            {
                headers.append(name, one);
            }
        }
    }

    return headers;
};

/**
 * POST 요청 하나를 처리기에 넘기고, 그 답(JSON 이거나 SSE)을 받은 그대로 흘려보낸다.
 *
 * ⚠ 몸은 이미 읽은 텍스트를 다시 담는다. 앞에 선 문(`oauth.guard`)이 몸을 먼저 읽을 수 있기 때문이다.
 * ⚠ 클라이언트가 답을 다 받기 전에 끊으면 요청의 신호로 처리기에 알려 그 요청을 멈춘다. 다 보낸 뒤에 닫힌 것은 끊긴 것이 아니다.
 */
export const serveFetch = async (handle, origin, request, response, text) =>
{
    const aborted = new AbortController();

    response.on("close", () =>
    {
        if (!response.writableFinished)
        {
            aborted.abort();
        }
    });

    const answer = await handle(new Request(`${origin}${request.url ?? "/"}`, { method: "POST", headers: webHeaders(request.headers), body: text, signal: aborted.signal }));

    response.writeHead(answer.status, Object.fromEntries(answer.headers.entries()));

    if (answer.body !== null)
    {
        for await (const chunk of answer.body)
        {
            response.write(chunk);
        }
    }

    response.end();
};
