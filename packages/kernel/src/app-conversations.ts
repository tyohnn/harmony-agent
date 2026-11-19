import { createHash } from "node:crypto";

import { conversationInsights, filterSessions, type ConversationFilter, type ConversationInsights, type SharedSession } from "@os-playground/apps";

import { systemKernel, type KernelConfig } from "./config";
import { developerRecords } from "./developer";
import { ownBundle } from "./own-bundle";

/**
 * 콘솔의 공유된 세션(7d-3). 개발자가 제 앱을 설치한 조직 가운데 「개발자에게 대화 공유」를 켠 조직의 대화만 읽는다.
 *
 * ⚠ **세 겹으로 좁힌다.** 제 묶음인가(아니면 `undefined`) → 스토어의 목록으로 설치했고 공유를 켰는가 → 그 조직에서 앱이 지금 가진
 *    `conversation.read` 범위(`developerRecords`)인가. 공유를 끄면 다음 부름부터 그 조직의 대화가 빠진다.
 * ⚠ **늘 가명이다.** 사람 · 에이전트는 개발자 기록의 가명이고, 조직은 앱마다 다른 가명(`조직 1a2b3c`)이다. 비밀은 개발자 기록과 같은
 *    `KERNEL_PSEUDONYM_SECRET`(없으면 `KERNEL_APP_SECRET`)이다.
 * ⚠ v0 은 호출할 때마다 조직과 세션을 모두 읽는다. 최근 세션 `limit` 개만 돌려준다.
 */
export interface SharedConversations
{
    readonly appId: string;
    /** 스토어의 목록으로 설치한 조직 수 */
    readonly installs: number;
    /** 그 가운데 대화를 공유한 조직 수 */
    readonly sharing: number;
    readonly insights: ConversationInsights;
    readonly sessions: ReadonlyArray<SharedSession>;
}

/** 조직의 가명. 앱마다 달라 다른 앱의 기록과 잇지 못한다 */
export const orgPseudonym = (tenantId: string, appId: string, env: NodeJS.ProcessEnv = process.env): string =>
{
    const secret = env.KERNEL_PSEUDONYM_SECRET ?? env.KERNEL_APP_SECRET ?? "";

    return `조직 ${createHash("sha256").update(`${secret}\u0000org\u0000${appId}\u0000${tenantId}`).digest("hex").slice(0, 6)}`;
};

export const sharedConversations = async (appId: string, filter: ConversationFilter, config: KernelConfig, options: { readonly limit?: number } = {}, env: NodeJS.ProcessEnv = process.env): Promise<SharedConversations | undefined> =>
{
    const bundle = await ownBundle(appId, config);

    if (bundle === undefined)
    {
        return undefined;
    }

    const listing = await config.store.listingOfBundle(bundle.id);
    const empty: SharedConversations = { appId, installs: 0, sharing: 0, insights: conversationInsights([]), sessions: [] };

    if (listing === undefined)
    {
        return empty;
    }

    const tenants = await config.store.listTenants();
    const rows = await Promise.all(tenants.map(async (tenant) =>
    {
        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 그 목록으로 추가한 사람이 있으면 그 조직은 설치한 조직이고, 가장 먼저 추가한 줄을 본다
        const installation = (await config.store.listAppInstallers(tenant.id, listing.slug)).find((row) => row.source?.kind === "listing" && row.source.listingId === listing.id);

        if (installation?.source?.kind !== "listing" || installation.source.listingId !== listing.id)
        {
            return { installed: false, sessions: [] };
        }

        // ⚠ 동의는 사람마다다(2026-11-18). 읽을 앱의 주인(가장 먼저 추가한 사람)이 대화 공유를 켰을 때만 그 사람의 앱으로 읽는다
        const grant = installation.userId === undefined ? undefined : await config.store.getAppGrant(tenant.id, installation.userId, listing.slug);

        if (grant?.shareConversations !== true)
        {
            return { installed: true, sessions: [] };
        }

        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 그 목록으로 가장 먼저 추가한 사람의 앱과 동의로 읽는다
        const records = await developerRecords(listing.slug, { pseudonymize: true }, { ...systemKernel(tenant.id, "app-store"), store: config.store, ...(installation.userId === undefined ? {} : { runner: { kind: "person" as const, userId: installation.userId } }) }, env);
        const org = orgPseudonym(tenant.id, listing.slug, env);

        return { installed: true, sharing: true, sessions: (records?.sessions ?? []).map((session): SharedSession => ({ ...session, org })) };
    }));
    const all = rows.flatMap((row) => row.sessions).sort((left, right) => right.started_at.localeCompare(left.started_at));
    const filtered = filterSessions(all, filter);

    return {
        appId,
        installs: rows.filter((row) => row.installed).length,
        sharing: rows.filter((row) => "sharing" in row).length,
        insights: conversationInsights(filtered),
        sessions: filtered.slice(0, options.limit ?? 100),
    };
};
