import { createHmac, timingSafeEqual } from "node:crypto";

import { Option, Schema } from "effect";

import { type KernelConfig } from "./config";
import { forgetGithubTokens, githubApp, type GithubApp } from "./github-app";

/**
 * 깃허브 앱의 웹훅(2026-11-08, `github-app.ts` 에서 뗐다). 서명을 확인하고, 깃허브에서 설치를 풀거나 막으면 그 번호가 붙은 조직의 설치를 푼다.
 */
/** 웹훅의 서명이 맞는가. `sha256=` 뒤의 hex 를 비교한다 */
export const webhookSignatureMatches = (secret: string, body: string, given: string | null): boolean =>
{
    if (given === null || !given.startsWith("sha256="))
    {
        return false;
    }

    const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
    const received = Buffer.from(given);

    return expected.length === received.length && timingSafeEqual(expected, received);
};

const InstallationEvent = Schema.Struct({ action: Schema.String, installation: Schema.Struct({ id: Schema.Number }) });

const decodeEvent = Schema.decodeUnknownOption(Schema.fromJsonString(InstallationEvent));

/** 설치가 끝난 것으로 보는 이벤트. 풀었거나 막았다 */
const ENDING_ACTIONS: ReadonlySet<string> = new Set(["deleted", "suspend"]);

export type WebhookOutcome = { readonly kind: "off" } | { readonly kind: "bad_signature" } | { readonly kind: "ignored" } | { readonly kind: "removed"; readonly tenantId: string };

/**
 * 깃허브 앱의 웹훅. 서명이 맞는 `installation` 이벤트 가운데 풀었거나 막은 것만 본다. 설치 번호로 조직을 찾아 그 조직의 설치를 삭제한다.
 *
 * ⚠ DB(`store`)는 조직을 모른 채 받는다. 사람 없는 길이라 번호가 조직을 정한다.
 */
export const githubWebhook = async (
    request: { readonly event: string | null; readonly signature: string | null; readonly body: string },
    store: Pick<KernelConfig["store"], "tenantOfGithubInstallation" | "clearGithubInstallation">,
    github: GithubApp = githubApp(),
): Promise<WebhookOutcome> =>
{
    if (github.kind === "off")
    {
        return { kind: "off" };
    }

    if (!webhookSignatureMatches(github.app.webhookSecret, request.body, request.signature))
    {
        return { kind: "bad_signature" };
    }

    const event = request.event === "installation" ? decodeEvent(request.body) : Option.none();

    if (Option.isNone(event) || !ENDING_ACTIONS.has(event.value.action))
    {
        return { kind: "ignored" };
    }

    const tenantId = await store.tenantOfGithubInstallation(event.value.installation.id);

    if (tenantId === undefined)
    {
        return { kind: "ignored" };
    }

    forgetGithubTokens();
    await store.clearGithubInstallation(tenantId);

    return { kind: "removed", tenantId };
};
