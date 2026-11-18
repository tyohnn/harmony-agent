import { connectionView, holderPerson, ownsConnection, personHolder, protectedByTools, type AppManifest, type ConnectionView, type CredentialHolder } from "@os-playground/apps";
import { canRegisterAgent, canSeeChannel, channelHolderOf, channelOfKey } from "@os-playground/agents";

import { rosterOf, seatOf, seesSeat } from "../access";
import { appTools, listApps } from "../apps";
import type { KernelConfig } from "../config";
import { withSessionCredentials } from "../session-spec";
import { probe } from "./discovery";
import { agentAccounts, type AgentAccounts } from "./agents";
import { activeCredential } from "./credentials";
import { appConnection, type AppConnection } from "./connect";

/**
 * 연결을 모아 보는 자리(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md` 「화면」). 앱 › 내 연결은 호출한
 * 사람의 줄을, 채널 설정의 연결은 그 채널의 턴이 쓰는 줄(비공개 채널은 그 채널, 공개 채널은 조직 공개)을 앱마다 보인다.
 *
 * ⚠ 지켜지지 않는 앱은 싣지 않는다. 연결할 것이 없다.
 * ⚠ 개인의 연결은 DM 안이 아니라 이 자리에서 맺는다(사람의 결정). 연결은 조직 · 앱 · 주인에 걸친 상태라 대화 하나의 자리가 아니다.
 * ⚠ 볼 수 없는 채널은 없는 것으로 답한다(부재).
 * ⚠ 「내 연결」의 앱 줄에는 조직 소유자에게만, 에이전트의 계정을 받는 앱에만 배포된 에이전트마다의 등록(`agents`)을 싣는다(2026-11-06).
 */
export interface ConnectionRow extends AppConnection
{
    readonly appId: string;
    readonly name: string;
    /** 이 앱에 등록한 배포된 에이전트의 에이전트 계정. 「내 연결」에서 조직 소유자가 볼 때만 있다 */
    readonly agents?: AgentAccounts;
}

export interface Connections
{
    readonly holder: CredentialHolder;
    readonly rows: ReadonlyArray<ConnectionRow>;
}

/** 보는 자리: `me`(호출한 사람) 이거나 채널의 키(`team:<번호>` · `project:<번호>`) */
export type ConnectionsTarget = string;

/** 그 자리의 주인. 사람 없이 호출하거나 볼 수 없는 채널 · 모양이 틀린 자리면 `undefined` 다 */
const holderFor = async (target: ConnectionsTarget, config: KernelConfig): Promise<CredentialHolder | undefined> =>
{
    if (config.principal.kind !== "person")
    {
        return undefined;
    }

    if (target === "me")
    {
        return personHolder(config.principal.userId);
    }

    const channel = channelOfKey(target);
    const roster = await rosterOf(config);

    return channel === undefined || !canSeeChannel(config.principal, channel, roster) ? undefined : channelHolderOf(channel, roster);
};

export const connectionsFor = async (target: ConnectionsTarget, config: KernelConfig): Promise<Connections | undefined> =>
{
    const holder = await holderFor(target, config);

    if (holder === undefined)
    {
        return undefined;
    }

    const rows = await Promise.all((await listApps(config)).map(async (app): Promise<ConnectionRow> =>
    {
        const [seen, agents] = await Promise.all([appConnection(app, holder, config), target === "me" ? agentAccounts(app, config) : undefined]);

        return { appId: app.id, name: app.name, ...seen, ...(agents === undefined ? {} : { agents }) };
    }));

    return { holder, rows: rows.filter((row) => row.protected) };
};

/**
 * 대화 안의 앱 화면이 보일 연결. 그 세션의 턴이 실제로 싣는 줄(주인의 줄, 없으면 조직 전체)의 상태와, 그 연결을 맺는 자리(`manageAt`: `me` ·
 * `team:<번호>` · `project:<번호>` · `org`)다. 세션이 없거나 볼 수 없으면 `undefined` 다.
 *
 * ⚠ 화면 안에서는 연결하지 않는다(사람의 결정). 화면은 상태와 맺는 자리로 가는 길만 세운다. 연결은 조직 · 앱 · 주인에 걸친 상태다.
 * ⚠ 남의 DM 을 보는 소유자에게도 맺는 자리는 그 DM 을 연 사람의 「내 연결」이다. 그 줄은 그 사람만 맺는다.
 */
export interface SessionConnection extends ConnectionView
{
    readonly protected: boolean;
    readonly manageAt: string;
    /** 맺는 자리가 호출한 사람의 것인가. 아니면 화면은 길을 세우지 않는다 */
    readonly mine: boolean;
}

export const sessionConnection = async (app: AppManifest, sessionId: string, config: KernelConfig): Promise<SessionConnection | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    if (record === undefined || !(await seesSeat(await seatOf(record, config), config)))
    {
        return undefined;
    }

    const scoped = await withSessionCredentials(sessionId, config);
    const active = await activeCredential(app.id, scoped);
    // ⚠ 에이전트 계정의 줄이면 그 등록은 조직 소유자가 「내 연결」에서 다룬다
    const agent = active?.kind === "agent";
    const holder = scoped.credentialHolder ?? "org";
    const person = holderPerson(holder);
    const manageAt = person === undefined && !agent ? holder : "me";
    const caller = config.principal.kind === "person" ? config.principal.userId : undefined;
    const mine = ownsConnection({ agent, holderPerson: person }, caller, agent && config.principal.kind === "person" && canRegisterAgent(config.principal, await rosterOf(config)));
    const view = connectionView(active, app.server.url);

    if (view.state !== "not-connected")
    {
        return { ...view, manageAt, mine, protected: true };
    }

    // ⚠ 전송이 열려 있어도 도구가 `securitySchemes` 로 oauth2 를 적었으면 지켜지는 앱이다(ChatGPT 의 섞인 인증)
    const probed = await probe(app.server.url);

    return { ...view, manageAt, mine, protected: probed.status === 401 || (probed.status !== 0 && protectedByTools(await appTools(app, scoped))) };
};
