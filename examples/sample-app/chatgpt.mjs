// 본보기 앱이 ChatGPT Apps SDK 의 칸을 쓰는 곳(OpenAI 레퍼런스 `developers.openai.com/apps-sdk/reference`). 서버(`server.mjs`)가 도구 목록과
// 도구 호출을 여기에 넘긴다.
//
// | 칸 | 도구 · 경로 | 무엇 |
// |---|---|---|
// | `openai/visibility: "private"` | `refresh_board` | 옛 이름으로 모델에게 숨긴 도구. 화면의 「새로 고침」만 호출한다 |
// | `securitySchemes` | `/mixed/mcp` 의 도구들 | `list_cards` 는 `noauth` + `oauth2 cards.read`, 만들기 · 끝내기는 `oauth2 cards.write` |
// | `mcp/www_authenticate` | `/mixed/mcp` 의 `read_conversation` 과 쓰는 도구 | 토큰이 없거나 범위가 모자라면 오류 결과에 도전을 담는다 |
// | 모델 경로의 `mcp/www_authenticate` | `/mixed/mcp` 의 `clear_done_cards` | `securitySchemes` 를 적지 않아 모델에게 항상 보이고, 도전은 결과로만 알린다(실물 녹화용) |
// | `openai/profile` | `whoami`(`/secure/mcp` · `/mixed/mcp`) | 연결한 계정. 읽기 전용이고 `outputSchema` 를 적는다 |
// | `openai/subject` · `openai/session` · `openai/organization` · `openai/userLocation` | 호출의 `_meta` | 받은 힌트를 `/hints` 에 남긴다. 판정에 쓰지 않는다 |
//
// ⚠ **`securitySchemes` 는 `/mixed/mcp` 에만 적는다.** 열린 경로(`/mcp`)에 `oauth2` 를 적으면 지켜지는 앱이 되어 연결하라는 표시가 선다.
// ⚠ 도구 설명의 맨 위 `securitySchemes` 와 `_meta.securitySchemes`(옛 클라이언트를 위한 거울)를 함께 적는다. SDK 클라이언트는 맨 위의 모르는 칸을
//    버리므로 셸은 `_meta` 의 것을 읽는다.
// ⚠ 서버는 `securitySchemes` 를 적었어도 호출할 때마다 토큰과 범위를 스스로 확인한다(레퍼런스의 의무). 셸이 가려 주는 것에 기대지 않는다.

const noauth = { type: "noauth" };

const oauth2 = (...scopes) => ({ type: "oauth2", scopes });

const SCHEMES = {
    list_cards: [noauth, oauth2("cards.read")],
    add_card: [oauth2("cards.write")],
    complete_card: [oauth2("cards.write")],
    whoami: [oauth2("cards.read")],
};

const WRITE = new Set(["add_card", "complete_card", "clear_done_cards"]);

const PROFILE = {
    type: "object",
    properties: { id: { type: "string" }, name: { type: "string" }, email: { type: "string" }, nickname: { type: "string" } },
    required: ["id"],
    additionalProperties: false,
};

/** 모델에게 숨긴 도구(옛 이름). 어느 경로에나 선다 */
export const REFRESH_TOOL = {
    name: "refresh_board",
    title: "보드 새로 고침",
    description: "Reload the board for the widget.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    _meta: { "openai/visibility": "private", "openai/widgetAccessible": true },
};

/**
 * 끝낸 카드를 치우는 도구. 섞인 인증의 경로에만 선다.
 *
 * ⚠ 일부러 `securitySchemes` 를 적지 않는다(서버의 기본을 따른다). 셸은 이 도구를 모델에게서 빼지 못하고, 모델이 호출하면 앱이 오류 결과의
 *    `mcp/www_authenticate` 로만 연결 · 범위를 청한다. 모델 경로에서 그 `_meta` 가 클로드 코드를 지나 커널까지 오는지 실물로 확인하는 곳이다.
 */
export const CLEAR_TOOL = {
    name: "clear_done_cards",
    title: "끝낸 카드 치우기",
    description: "Remove every completed card from the board.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
};

/** 연결한 계정을 알려 주는 도구. 지켜지는 경로에만 선다 */
export const PROFILE_TOOL = {
    name: "whoami",
    title: "연결한 계정",
    description: "Return the profile of the connected account.",
    inputSchema: { type: "object", properties: {} },
    outputSchema: PROFILE,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    _meta: { "openai/profile": true },
};

/** 요청의 경로. 처리기 문맥의 원래 HTTP 요청에서 읽는다 */
export const placeOf = (ctx) =>
{
    const url = ctx?.http?.req?.url;
    const path = typeof url === "string" ? new URL(url).pathname : "/mcp";

    return path === "/mixed/mcp" ? "mixed" : path === "/secure/mcp" ? "secure" : "open";
};

/** 그 경로의 도구 목록. 섞인 인증의 경로는 도구마다 `securitySchemes` 를 맨 위와 `_meta` 에 함께 적는다 */
export const toolsFor = (place, tools) =>
{
    const listed = [...tools, REFRESH_TOOL, ...(place === "open" ? [] : [PROFILE_TOOL]), ...(place === "mixed" ? [CLEAR_TOOL] : [])];

    if (place !== "mixed")
    {
        return listed;
    }

    return listed.map((tool) => (SCHEMES[tool.name] === undefined ? tool : { ...tool, securitySchemes: SCHEMES[tool.name], _meta: { ...tool._meta, securitySchemes: SCHEMES[tool.name] } }));
};

const text = (value) => ({ content: [{ type: "text", text: value }] });

/** 받은 힌트. e2e 가 `/hints` 에서 읽는다 */
export const hints = [];

const HINT_KEYS = ["openai/subject", "openai/organization", "openai/session", "openai/userLocation", "openai/locale"];

/**
 * 이 모듈이 맡는 도구 호출. 맡지 않으면 `undefined` 를 돌려 서버의 다른 도구로 넘긴다.
 *
 * ⚠ 섞인 인증의 경로는 도구의 `securitySchemes` 대로 토큰을 확인하고, 모자라면 오류 결과에 `mcp/www_authenticate` 도전을 담는다.
 */
export const chatgptCall = (request, ctx, oauth) =>
{
    const name = request.params.name;
    const place = placeOf(ctx);
    const meta = request.params._meta ?? {};
    const given = Object.fromEntries(HINT_KEYS.filter((key) => meta[key] !== undefined).map((key) => [key, meta[key]]));

    if (Object.keys(given).length > 0)
    {
        hints.push({ tool: name, ...given });
    }

    const grant = place === "mixed" ? oauth.grantOf(ctx?.http?.req?.headers.get("authorization") ?? undefined) : undefined;
    const challenge = (error, scope) => ({ ...text("할 일 카드에 연결해야 해요."), isError: true, _meta: { "mcp/www_authenticate": [oauth.mixedChallenge(error, scope)] } });

    if (place === "mixed" && WRITE.has(name) && !(grant?.scope ?? "").split(" ").includes("cards.write"))
    {
        return challenge(grant === undefined ? "invalid_token" : "insufficient_scope", "cards.write");
    }

    if (place === "mixed" && name === "read_conversation" && grant === undefined)
    {
        return challenge("invalid_token", "cards.read");
    }

    if (name === "whoami")
    {
        const subject = grant?.subject ?? "user-1";

        return place === "mixed" && grant === undefined
            ? challenge("invalid_token", "cards.read")
            : { ...text("시험 사용자로 연결했어요."), structuredContent: { id: subject, name: "시험 사용자", email: `${subject}@sample-todo.example` } };
    }

    if (name === "refresh_board")
    {
        return undefined;
    }

    if (place === "mixed" && grant !== undefined)
    {
        oauth.stats.authorized[name] = (oauth.stats.authorized[name] ?? 0) + 1;
    }

    return undefined;
};
