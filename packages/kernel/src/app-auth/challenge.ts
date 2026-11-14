import { connectionView, type AppManifest, type BearerChallenge, type ToolConnection } from "@os-playground/apps";
import { credentialAllowed } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import type { AuthFailure } from "../mcp-client";
import { activeCredential, markReconnect, noteScopeShortfall } from "./credentials";

/**
 * 앱 서버의 Bearer 도전을 처리하는 곳 하나(7b-2 의 401 · 403 과 ChatGPT 의 `mcp/www_authenticate`).
 *
 * ⚠ **HTTP 의 도전과 도구 결과의 도전이 같은 처리기를 지난다.** 전송이 401 을 받든(`mcp-client.ts`), 403 `insufficient_scope` 를 받든, 도구가
 *    오류 결과의 `_meta["mcp/www_authenticate"]` 로 도전을 싣든 금고에 같은 것을 적고 같은 이유로 답한다. 화면은 그 이유로 「연결하기」 ·
 *    「다시 연결하기」 · 「권한 더 받기」를 세운다.
 * ⚠ **`insufficient_scope` 면 연결은 「연결됨」 그대로 두고 모자란 범위를 적는다**(2026-11-06 에 다시 정함). 도구 이름(`tool`)을 주면 그 도구만
 *    막고, 같은 연결의 다른 도구는 그대로 호출한다. 범위는 사람이 「권한 더 받기」로 다시 동의해 늘린다. 연결하지 않은 앱이면 연결부터 해야 한다.
 *    OpenAI 의 예처럼 토큰이 없는 부름에 `insufficient_scope` 를 싣는 서버도 있다.
 * ⚠ 그 밖의 도전(`invalid_token` · 이유 없음)은 연결한 앱이면 줄 전체를 「다시 연결(revoked)」로, 아니면 연결부터다. 토큰이 무효면 어느 도구도 호출할 수 없다.
 * ⚠ 적는 줄은 이 부름이 실은 줄(청중의 주인 → 조직 공개, `activeCredential`)이다. 다른 주인의 줄은 건드리지 않는다.
 */
export const settleChallenge = async (app: AppManifest, config: KernelConfig, challenge: BearerChallenge, connected: boolean, tool?: string, now: Date = new Date()): Promise<AuthFailure> =>
{
    if (challenge.error === "insufficient_scope")
    {
        if (connected)
        {
            await noteScopeShortfall(app, config, { ...(challenge.scope === undefined ? {} : { scope: challenge.scope }), ...(tool === undefined ? {} : { tool }) }, now);
        }

        return connected ? "insufficient-scope" : "auth-required";
    }

    const credential = connected ? await activeCredential(app.id, config) : undefined;

    if (credential !== undefined)
    {
        await markReconnect(config, credential, "revoked", now);
    }

    return connected ? "needs-reconnect" : "auth-required";
};

/**
 * 도구를 선택할 때 보는 그 앱의 지금 연결(`securitySchemes` · 막힌 도구). 이 부름이 실을 줄(청중의 주인 → 조직 공개, `activeCredential`)이 연결됨이고
 * 부름의 금고 줄(세션이 실행되는 환경의 「앱 자격 증명」)에 들어야 연결한 것이다. 토큰을 풀거나 갱신하지 않는다.
 */
export const toolConnection = async (app: AppManifest, config: KernelConfig): Promise<ToolConnection> =>
{
    const credential = credentialAllowed(config.appCredentials, app.id) ? await activeCredential(app.id, config) : undefined;
    const view = connectionView(credential, app.server.url);

    if (view.state !== "connected")
    {
        return { connected: false };
    }

    return { connected: true, ...(view.scope === undefined ? {} : { scope: view.scope }), ...(view.blockedTools === undefined ? {} : { blockedTools: view.blockedTools }) };
};
