/**
 * 뜨기 전에 모델의 키를 확인한다(2026-11-23, `docs/findings.md` 「Console 키를 Anthropic 이 거절하면 뜨기는 「Not logged in」으로 끝난다」).
 *
 * ⚠ **거절된 키는 창을 띄우기 전에 멈춘다.** 대리 창구는 위의 401 을 그대로 실행기에 흘려보내고, 클로드 코드는 그 답을 몇 분 되풀이한 뒤
 *    「Not logged in · Please run /login」 한 줄로 턴을 끝낸다. 그 글로는 키가 거절됐다는 것을 알 수 없어, 여기서 값이 들지 않는 호출로 먼저 묻는다.
 * ⚠ 키의 차례는 커널(`packages/kernel/src/config.ts` 의 `consoleKey` · `routeOf`)과 같다. Console 키(`CLAUDE_API_KEY` → `ANTHROPIC_API_KEY`)가 먼저이고,
 *    없을 때만 Vercel AI Gateway(`AI_GATEWAY_API_KEY`)를 지난다. 커널의 차례를 바꾸면 여기도 바꾼다.
 * ⚠ 거절(401 · 403)과 닿지 못함만 멈춘다. 그 밖의 답(429 · 5xx)은 잠깐의 일일 수 있어 뜨기를 이어 간다.
 */

const ANTHROPIC_URL = "https://api.anthropic.com";

const GATEWAY_URL = "https://ai-gateway.vercel.sh";

const filled = (value) => (value ?? "") !== "";

/** 커널과 같은 차례로 고른 키의 길. 값은 돌려주지 않고 이름만 알린다 */
export const keyRouteOf = (env) =>
{
    if (filled(env.CLAUDE_API_KEY))
    {
        return { route: "anthropic", name: "CLAUDE_API_KEY", key: env.CLAUDE_API_KEY };
    }

    if (filled(env.ANTHROPIC_API_KEY))
    {
        return { route: "anthropic", name: "ANTHROPIC_API_KEY", key: env.ANTHROPIC_API_KEY };
    }

    return filled(env.AI_GATEWAY_API_KEY) ? { route: "gateway", name: "AI_GATEWAY_API_KEY", key: env.AI_GATEWAY_API_KEY } : { route: "none" };
};

/** 값이 들지 않는 확인 호출. Anthropic 은 모델 목록, 게이트웨이는 시나리오 모델의 토큰 세기다(게이트웨이의 모델 목록은 키 없이도 답한다) */
const probeOf = (way, model) =>
    way.route === "anthropic"
        ? { url: `${ANTHROPIC_URL}/v1/models?limit=1`, init: { method: "GET", headers: { "x-api-key": way.key, "anthropic-version": "2023-06-01" } } }
        : {
            url: `${GATEWAY_URL}/v1/messages/count_tokens`,
            init: { method: "POST", headers: { authorization: `Bearer ${way.key}`, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model: model.gatewayId, messages: [{ role: "user", content: "hi" }] }) },
        };

/** 답의 오류 글. Anthropic 과 게이트웨이 모두 `{ error: { message } }` 다. 읽지 못하면 빈 글이다 */
const errorMessageOf = async (response) =>
{
    try
    {
        const body = await response.json();

        return typeof body?.error?.message === "string" ? body.error.message : "";
    }
    catch
    {
        return "";
    }
};

/** 거절된 Console 키를 비우고 게이트웨이로 뜨는 길. 게이트웨이 키가 있을 때만 알린다 */
const gatewayHint = (way, env) =>
    way.route === "anthropic" && filled(env.AI_GATEWAY_API_KEY) ? " 게이트웨이 키가 있으니 Console 키를 비우고(CLAUDE_API_KEY= ANTHROPIC_API_KEY= npm run record -- <이름>) 게이트웨이로 뜰 수 있어요." : "";

/**
 * 뜰 키를 확인한다. `{ ok: true, route, name }` 이거나 멈출 이유(`{ ok: false, reason }`)다. 이유에 키의 값은 싣지 않는다.
 * `model` 은 시나리오의 모델(`@os-playground/session` 의 `MODELS` 한 줄)이고, `send` 는 `fetch` 모양이다.
 */
export const checkModelKey = async (env, model, send = fetch) =>
{
    const way = keyRouteOf(env);

    if (way.route === "none")
    {
        return { ok: false, reason: "모델의 키가 없어요. CLAUDE_API_KEY · ANTHROPIC_API_KEY · AI_GATEWAY_API_KEY 가운데 하나를 넣습니다" };
    }

    const probe = probeOf(way, model);
    let response;

    try
    {
        response = await send(probe.url, probe.init);
    }
    catch (error)
    {
        return { ok: false, reason: `${way.name} 를 확인하러 ${new URL(probe.url).host} 에 닿지 못했어요(${error instanceof Error ? error.message : String(error)})` };
    }

    if (response.status === 401 || response.status === 403)
    {
        const message = await errorMessageOf(response);

        return {
            ok: false,
            reason: `${new URL(probe.url).host} 가 ${way.name} 를 거절했어요(${response.status}${message === "" ? "" : ` ${message}`}). 이 키로 뜨면 클로드 코드가 「Not logged in · Please run /login」으로 끝납니다. 키를 바꿉니다.${gatewayHint(way, env)}`,
        };
    }

    return { ok: true, route: way.route, name: way.name };
};
