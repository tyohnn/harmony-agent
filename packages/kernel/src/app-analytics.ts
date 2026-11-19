import { appAnalytics, modelToolFacts, type AppAnalytics, type OrgUsage, type ToolCallFact } from "@os-playground/apps";

import type { KernelConfig } from "./config";
import { ownBundle } from "./own-bundle";

/**
 * 콘솔의 애널리틱스(7d-2). 개발자가 제 앱을 설치한 조직들의 사용량을 모아 본다.
 *
 * ⚠ **제 묶음만 본다.** 호출한 사람의 개발자 프로필이 그 앱 번호의 묶음을 갖지 않으면 없는 것(`undefined`)으로 답한다.
 * ⚠ **스토어의 목록으로 설치한 조직만 센다.** 개발자가 제 버전을 써 본 설치(`version`)와 같은 번호의 사설 앱은 세지 않는다.
 * ⚠ 조직마다의 줄과 대화의 글은 밖으로 내지 않는다. 도메인의 `appAnalytics` 가 집계만 낸다.
 * ⚠ 커널이 DB 를 조직마다 직접 읽는다(전역 표인 목록 → 조직의 설치 · 세션 · 앱이 한 일). v0 은 호출할 때마다 조직과 세션을 모두 읽는다.
 *    조직과 세션이 많아지면 앱마다 사용량을 쌓는 표를 둔다.
 */
export interface ConsoleAnalytics extends AppAnalytics
{
    readonly appId: string;
    /** 스토어에 게시됐는지. 게시 전이면 설치가 없다 */
    readonly listed: boolean;
}

/** 한 조직에서 그 앱의 도구를 호출한 것: 세션의 이벤트(모델)와 앱이 한 일(화면) */
const factsIn = async (tenantId: string, appId: string, config: Pick<KernelConfig, "store">): Promise<ReadonlyArray<ToolCallFact>> =>
{
    const [open, archived, calls] = await Promise.all([
        config.store.listSessions(tenantId),
        config.store.listSessions(tenantId, { archived: true }),
        config.store.listAppCalls(tenantId, { appId }),
    ]);
    const fromSessions = await Promise.all([...open, ...archived].map(async (session) =>
    {
        const entries = await config.store.readEvents(session.id);
        const events = entries.flatMap((entry) => (entry.kind === "event" ? [{ at: entry.at, event: entry.event }] : []));

        return modelToolFacts(appId, session.id, Date.parse(session.createdAt), events);
    }));
    const fromWidgets = calls.flatMap((call): ReadonlyArray<ToolCallFact> =>
        call.api === "widget.tool" && call.sessionId !== undefined && call.detail?.tool !== undefined
            ? [{ sessionId: call.sessionId, tool: call.detail.tool, source: "widget", ok: call.status < 400 && call.detail.outcome !== "error", at: Date.parse(call.at) }]
            : []);

    return [...fromSessions.flat(), ...fromWidgets];
};

export const consoleAnalytics = async (appId: string, config: KernelConfig, now: Date = new Date(), days = 30): Promise<ConsoleAnalytics | undefined> =>
{
    const bundle = await ownBundle(appId, config);

    if (bundle === undefined)
    {
        return undefined;
    }

    const listing = await config.store.listingOfBundle(bundle.id);

    if (listing === undefined)
    {
        return { appId, listed: false, ...appAnalytics([], now, days) };
    }

    const tenants = await config.store.listTenants();
    const orgs = await Promise.all(tenants.map(async (tenant): Promise<ReadonlyArray<OrgUsage>> =>
    {
        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 그 목록으로 추가한 사람이 있으면 그 조직은 설치한 조직이고, 가장 먼저 추가한 줄을 본다
        const installation = (await config.store.listAppInstallers(tenant.id, listing.slug)).find((row) => row.source?.kind === "listing" && row.source.listingId === listing.id);

        if (installation?.source?.kind !== "listing" || installation.source.listingId !== listing.id)
        {
            return [];
        }

        return [{ installedAt: installation.installedAt, versionId: installation.source.versionId, calls: await factsIn(tenant.id, listing.slug, config) }];
    }));

    return { appId, listed: true, ...appAnalytics(orgs.flat(), now, days) };
};
