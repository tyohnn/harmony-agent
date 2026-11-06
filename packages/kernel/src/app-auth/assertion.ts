import { randomUUID } from "node:crypto";

import { assertionBody, assertionClaims, audienceMark, holderPerson, readTokens, sealContext, type AppCredential, type AppManifest } from "@os-playground/apps";
import { audiencePeople, channelOfKey } from "@os-playground/agents";

import { rosterOf } from "../access";
import { assertionKeys, signJwt } from "../assertion-keys";
import type { KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { callHolder, credentialFields, openSecrets, openVault, storeTokens, type Bearer } from "./credentials";
import { discover } from "./discovery";
import { postForm } from "./http";

/**
 * 채널의 신원으로 토큰을 받는다(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md` 「채널의 연결」 1단계).
 * 채널의 신원을 받는 앱(매니페스트의 `identity`)을 비공개 채널의 차례가 부르면, 사람이 연결하지 않아도 커널이 증서를 서명해 앱의 토큰 끝점에 내민다.
 *
 * ⚠ **증서는 그 채널의 사람 구성원 가운데 이 앱에 자기 연결을 맺은 사람의 상대 쪽 사용자 번호(`subject`)를 싣는다.** 맺지 않은 사람은 수만 싣고, 앱은 그
 *    사람을 「아무것도 볼 수 없는 사람」으로 세어 교집합을 비운다. 그래서 채널에 사람을 더하면 범위는 좁아질 수만 있다.
 * ⚠ 받은 토큰은 그 채널의 금고 줄에 봉인해 두고, 끝나 가거나 구성원의 지문이 바뀌면 다시 내민다. 갱신 토큰은 받지 않는다. 다시 내미는 일은 그 줄의
 *    잠금 안에서 해서 서버 여럿이 함께 내밀지 않는다.
 * ⚠ 서명 열쇠가 없거나(프로덕션에 `KERNEL_ASSERTION_KEY` 가 없다) 앱이 증서를 거절하면 그 차례는 그 앱을 쓰지 못한다(`unavailable`). 줄은 「다시 연결」로
 *    적어 채널 설정이 알 수 있게 한다.
 */
interface Audience
{
    readonly subjects: ReadonlyArray<string>;
    readonly unlinked: number;
    readonly mark: string;
}

/** 증서에 실을 구성원. 그 채널의 사람 구성원마다 그 사람이 이 앱에 맺은 줄의 `subject` 다 */
const audienceFor = async (appId: string, holder: string, config: KernelConfig): Promise<Audience | undefined> =>
{
    const channel = channelOfKey(holder);

    if (channel === undefined)
    {
        return undefined;
    }

    const people = audiencePeople({ kind: "channel", channel }, await rosterOf(config));
    const linked = new Map((await config.store.listAppCredentials(config.tenantId))
        .filter((row) => row.appId === appId && row.subject !== undefined && row.status !== "pending")
        .flatMap((row) =>
        {
            const person = holderPerson(row.holder);

            return person === undefined || row.subject === undefined ? [] : [[person, row.subject] as const];
        }));
    const subjects = people.flatMap((person) => linked.get(person) ?? []);
    const unlinked = people.length - subjects.length;

    return { subjects, unlinked, mark: audienceMark(subjects, unlinked) };
};

/** 받아 둔 토큰을 그대로 써도 되는가. 증서로 받았고, 같은 구성원이며, 끝나기까지 넉넉하다 */
const reusable = (credential: AppCredential | undefined, keys: ReadonlyArray<Buffer>, tenantId: string, mark: string, now: Date, marginMs: number): string | undefined =>
{
    if (credential?.sealed === undefined || credential.status !== "connected")
    {
        return undefined;
    }

    const secrets = openSecrets(keys, credential.sealed, sealContext(tenantId, credential.appId, "tokens", credential.holder));
    const fresh = credential.expiresAt === undefined || Date.parse(credential.expiresAt) - now.getTime() > marginMs;

    return secrets?.registration === "assertion" && secrets.audience === mark && fresh ? secrets.accessToken : undefined;
};

export const assertedBearer = async (app: AppManifest, config: KernelConfig, options: { readonly now: Date; readonly marginMs: number; readonly force: boolean }): Promise<Bearer> =>
{
    const holder = callHolder(config);
    const vault = openVault(config);
    const keys = assertionKeys(config.root);
    const audience = await audienceFor(app.id, holder, config);

    if (!vault.ok || !keys.ok || audience === undefined)
    {
        return { kind: "unavailable" };
    }

    return config.store.lockAppCredential(config.tenantId, app.id, holder, async (): Promise<Bearer> =>
    {
        const credential = await config.store.getAppCredential(config.tenantId, app.id, holder);
        const kept = options.force ? undefined : reusable(credential, vault.keys, config.tenantId, audience.mark, options.now, options.marginMs);

        if (kept !== undefined)
        {
            return { kind: "token", token: kept };
        }

        const found = await discover(app.server.url);

        if (!found.ok)
        {
            return { kind: "unavailable" };
        }

        const { authorizationServer: server, resource, challengeScope } = found.value;
        const issuer = publicUrl();
        const claims = assertionClaims({
            issuer,
            subject: `${issuer}/channels/${holder.replace(":", "/")}`,
            ...(config.credentialActor === undefined ? {} : { actor: `${issuer}/deployments/${config.credentialActor}` }),
            tokenEndpoint: server.tokenEndpoint,
            tenantId: config.tenantId,
            channel: holder,
            subjects: audience.subjects,
            unlinked: audience.unlinked,
            ...(challengeScope === undefined ? {} : { scope: challengeScope }),
            now: options.now,
            jti: randomUUID(),
        });
        const answer = await postForm(server.tokenEndpoint, assertionBody({ assertion: signJwt(keys, claims), resource, ...(challengeScope === undefined ? {} : { scope: challengeScope }) }), { clientId: issuer, auth: "none" });
        const tokens = answer.status === 200 ? readTokens(answer.body, options.now, challengeScope === undefined ? {} : { scope: challengeScope }) : undefined;
        const base = credential === undefined ? { appId: app.id, holder, status: "pending" as const } : credentialFields(credential);

        if (tokens?.ok !== true)
        {
            console.error(`[kernel] 앱이 채널의 신원 증서를 받지 않았어요(${app.id}, ${answer.status})`);
            await config.store.saveAppCredential(config.tenantId, { ...base, status: credential?.sealed === undefined ? "pending" : "needs-reconnect", reason: "revoked", now: options.now.toISOString() });

            return { kind: "unavailable" };
        }

        const { refreshToken: _refresh, ...issued } = tokens.value;

        await storeTokens(config, vault.key, { ...base, holder, status: "connected", issuer: server.issuer, clientId: issuer, resource, tenantId: config.tenantId, createdAt: options.now.toISOString(), updatedAt: options.now.toISOString() }, issued, {
            tokenEndpoint: server.tokenEndpoint,
            clientAuth: "none",
            registration: "assertion",
            redirectUri: "",
            audience: audience.mark,
        }, options.now);

        return { kind: "token", token: tokens.value.accessToken };
    });
};
