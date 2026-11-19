import { connectionView, personHolder, protectedByTools, type AppManifest, type ConnectionView, type CredentialHolder } from "@os-playground/apps";
import { runnerPerson } from "@os-playground/agents";

import { seatOf, seesSeat } from "../access";
import { appTools, listApps } from "../apps";
import { runnerOfCall, type KernelConfig } from "../config";
import { withSessionCredentials } from "../session-spec";
import { probe } from "./discovery";
import { activeCredential } from "./credentials";
import { appConnection, type AppConnection } from "./connect";

/**
 * 연결을 모아 보는 자리. 앱 › 내 앱 · 앱 상세는 호출한 사람이 추가한 앱마다 그 사람의 연결을 보인다.
 *
 * ⚠ **연결은 사람마다만이다**(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`). 조직 전체 · 채널 ·
 *    에이전트 계정의 연결은 걷었다. 그래서 보는 자리는 호출한 사람(`me`) 하나다.
 * ⚠ 지켜지지 않는 앱은 싣지 않는다. 연결할 것이 없다.
 */
export interface ConnectionRow extends AppConnection
{
    readonly appId: string;
    readonly name: string;
}

export interface Connections
{
    readonly holder: CredentialHolder;
    readonly rows: ReadonlyArray<ConnectionRow>;
}

/** 호출한 사람이 추가한 앱마다 그 사람의 연결. 사람 없이 호출하면 `undefined` 다 */
export const connectionsFor = async (config: KernelConfig): Promise<Connections | undefined> =>
{
    if (config.principal.kind !== "person")
    {
        return undefined;
    }

    // ⚠ 실행 주체를 호출한 사람으로 둔다. 세션에 묶인 설정이 들어와도 내 연결은 내 줄이다
    const mine: KernelConfig = { ...config, runner: { kind: "person", userId: config.principal.userId } };
    const holder = personHolder(config.principal.userId);
    const rows = await Promise.all((await listApps(mine)).map(async (app): Promise<ConnectionRow> => ({ appId: app.id, name: app.name, ...(await appConnection(app, holder, mine)) })));

    return { holder, rows: rows.filter((row) => row.protected) };
};

/**
 * 대화 안의 앱 화면이 보일 연결. 그 세션의 실행 주체의 줄의 상태와, 그 연결을 맺는 자리(`manageAt`: 늘 `me`)다. 세션이 없거나 볼 수 없으면
 * `undefined` 다.
 *
 * ⚠ 화면 안에서는 연결하지 않는다(사람의 결정). 화면은 상태와 맺는 자리로 가는 길만 세운다.
 * ⚠ **실행 주체가 호출한 사람이 아니면(남이 만든 프로젝트 · 남의 DM) `view-only` 이고 그 사람의 줄의 상태를 돌려주지 않는다**(보안 리뷰 2026-11-18).
 *    보는 것과 그 사람의 연결을 들여다보는 것은 다르다. 화면은 프레임도 `view-only` 로 받으므로 연결 자리를 그리지 않는다.
 * ⚠ 실행 주체가 아무도 아니면(사람도 프로젝트도 없는 턴) 어느 줄도 싣지 않는다. 화면은 상태만 세우고 길을 세우지 않는다(`mine: false`).
 */
export interface SessionConnection extends ConnectionView
{
    readonly protected: boolean;
    readonly manageAt: string;
    /** 맺는 자리가 호출한 사람의 것인가. 아니면 화면은 길을 세우지 않는다 */
    readonly mine: boolean;
}

export const sessionConnection = async (app: AppManifest, sessionId: string, config: KernelConfig): Promise<SessionConnection | "view-only" | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    if (record === undefined || !(await seesSeat(await seatOf(record, config), config)))
    {
        return undefined;
    }

    const scoped = await withSessionCredentials(sessionId, config);
    const owner = runnerPerson(runnerOfCall(scoped));
    const caller = config.principal.kind === "person" ? config.principal.userId : undefined;

    if (owner !== undefined && caller !== undefined && owner !== caller)
    {
        return "view-only";
    }

    const active = await activeCredential(app.id, scoped);
    const manageAt = "me";
    const mine = owner !== undefined && owner === caller;
    const view = connectionView(active, app.server.url);

    if (view.state !== "not-connected")
    {
        return { ...view, manageAt, mine, protected: true };
    }

    // ⚠ 전송이 열려 있어도 도구가 `securitySchemes` 로 oauth2 를 적었으면 지켜지는 앱이다(ChatGPT 의 섞인 인증)
    const probed = await probe(app.server.url);

    return { ...view, manageAt, mine, protected: probed.status === 401 || (probed.status !== 0 && protectedByTools(await appTools(app, scoped))) };
};
