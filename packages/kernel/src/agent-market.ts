import { randomUUID } from "node:crypto";

import {
    canHireMarketListing,
    canUseAgent,
    marketAppsVerdict,
    marketCategoriesOf,
    marketPublishVerdict,
    newerMarketVersion,
    OPERATOR_AGENTS,
    ownsInstance,
    pendingMarketVersion,
    rejectReasonOf,
    standsInMarket,
    type AgentConfig,
    type AgentInstance,
    type MarketCategory,
    type MarketListing,
    type MarketReview,
    type OperatorAgent,
    type SourceKind,
    type Store,
    type UnlistedApp,
} from "@os-playground/agents";
import { isReviewerOf, reviewerList } from "@os-playground/apps";

import { personOf, type KernelConfig } from "./config";
import { hirerOf, seatInstance, type DeploymentSpec } from "./instances";
import { myInstallations } from "./installations";

/**
 * 에이전트 마켓플레이스(2026-11-23, `docs/decisions/2026-11-23-에이전트-마켓플레이스는-심사를-거치고-스토어-앱만-쓴다.md`). 판정은 도메인의 `agent-market.ts` 다.
 *
 * ⚠ **올리기는 정의의 주인만 하고, 앱 칸은 스토어 앱만 가리킨다.** 판정은 올리는 사람이 그 앱을 추가한 줄의 출처로 한다(`marketAppsVerdict`).
 *    올리는 버전의 설정에서 명령 훅은 걷는다. 트리거와 도구는 남기고 심사 화면 · 고용 화면에 보이며, 받은 사람의 프로젝트에는 꺼진 채 복사된다.
 * ⚠ **심사는 심사자 명부(`OS_REVIEWERS`)에 적힌 사람만 하고, 거절에는 이유가 있어야 한다**(`isMarketReviewer`). 심사 화면은 스킬과 같은 `/apps/review` 다.
 *    스킬 심사와 달리 명부가 비어도 조직 소유자로 대신하지 않는다. 전역 표라 한 조직의 소유자가 모든 조직에 설 줄을 정하면 안 된다(2026-11-23 보안 리뷰).
 *    올린 사람은 제 게시본을 심사하지 못한다.
 * ⚠ **다른 조직의 사람에게는 서 있는 게시본만 보이고, 게시본의 설정만 싣는다.** 원본 정의 · 올린 사람 · 그 사람의 앱 설치와 연결은 싣지 않고,
 *    올린 쪽의 이름은 조직의 이름(운영이면 「기본 제공」)만 보인다(스킬 스토어와 같다).
 * ⚠ 받은 사람은 사본 없이 그대로 고용하고(`hireMarketListing`), 「새 버전」과 「업데이트」는 조직 공유와 같되 심사를 통과한 버전만 내민다(`agent-listings.ts` 의 `hiredListing`).
 * ⚠ 운영이 올린 게시본은 서버가 뜰 때 맞춘다(`ensureOperatorListings`). 하모니를 세우는 길처럼 멱등이다.
 */
export const OPERATOR_NAME = "기본 제공";

/** 마켓의 심사자인가. 명부(`OS_REVIEWERS`)에 적힌 사람만이고, 명부가 비면 아무도 아니다(스킬 심사의 소유자 대체를 쓰지 않는다) */
export const isMarketReviewer = (config: Pick<KernelConfig, "principal">, env: NodeJS.ProcessEnv = process.env): boolean =>
    isReviewerOf(config.principal.kind === "person" ? { userId: config.principal.userId, role: config.principal.role } : undefined, reviewerList(env.OS_REVIEWERS), true);

/** 올린 쪽의 이름. 사람이 올렸으면 그 조직의 이름이고, 조직을 읽지 못하면 「조직」이다 */
const publisherNames = async (store: Store): Promise<(listing: MarketListing) => string> =>
{
    const names = new Map((await store.listTenants()).map((tenant) => [tenant.id, tenant.name]));

    return (listing) => (listing.publisher.kind === "operator" ? OPERATOR_NAME : names.get(listing.publisher.tenantId) ?? "조직");
};

/** 부른 사람이 올린 게시본인가 */
const isMine = (listing: MarketListing, config: KernelConfig): boolean =>
    listing.publisher.kind === "person" && listing.publisher.tenantId === config.tenantId && listing.publisher.userId === hirerOf(config);

/** 다른 조직에도 보이는 마켓 게시본 한 줄. 원본 정의 · 올린 사람의 번호는 싣지 않는다 */
export interface MarketEntry
{
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    readonly categories: ReadonlyArray<MarketCategory>;
    /** 서 있는 버전. 아직 심사를 통과하지 않았으면 없다(올린 사람에게만 그런 줄이 보인다) */
    readonly version?: number;
    readonly publisherName: string;
    readonly operator: boolean;
    /** 부른 사람이 올린 게시본인가 */
    readonly mine: boolean;
}

const entryOf = (listing: MarketListing, publisherName: string, mine: boolean): MarketEntry => ({
    id: listing.id,
    name: listing.name,
    ...(listing.description === undefined ? {} : { description: listing.description }),
    categories: listing.categories,
    ...(listing.version === undefined ? {} : { version: listing.version }),
    publisherName,
    operator: listing.publisher.kind === "operator",
    mine,
});

/** 주인이 보는 내 정의의 마켓 게시본. 심사 상태와 거절 이유를 싣는다. 없으면 `undefined` 다 */
export const myMarketListing = async (agentId: string, config: KernelConfig): Promise<MarketListing | undefined> =>
{
    const person = hirerOf(config);
    const agent = await config.store.getAgent(config.tenantId, agentId);

    if (person === undefined || agent === undefined || !canUseAgent(config.principal, agent))
    {
        return undefined;
    }

    return (await config.store.listTenantMarketListings(config.tenantId, { agentId, publishedBy: person }))[0];
};

export type MarketPublishOutcome =
    | { readonly ok: true; readonly listing: MarketListing }
    | { readonly ok: false; readonly reason: "missing" | "archived" | "current" | "apps-unset" }
    | { readonly ok: false; readonly reason: "not-store"; readonly apps: ReadonlyArray<UnlistedApp & { readonly name: string }> };

/**
 * 내 정의의 지금 버전을 마켓에 올린다(처음이면 「마켓플레이스에 게시」, 있으면 새 버전). 올린 버전은 심사 중으로 서고, 앞서 통과한 버전은 그대로 선다.
 * 남의 정의 · 하모니 · 없는 정의는 `missing`, 보관한 정의는 `archived`, 지금 버전을 이미 올렸으면 `current`, 앱 칸이 없거나 스토어 앱이 아닌 앱을 쓰면 그 이유다.
 */
export const publishToMarket = async (agentId: string, categories: ReadonlyArray<string>, config: KernelConfig, now: Date = new Date()): Promise<MarketPublishOutcome> =>
{
    const publisher = hirerOf(config);
    const agent = await config.store.getAgent(config.tenantId, agentId);
    const verdict = publisher === undefined ? "missing" : marketPublishVerdict(config.principal, agent, agent === undefined ? undefined : await myMarketListing(agentId, config));

    if (publisher === undefined || agent === undefined || (verdict !== "publish" && verdict !== "republish"))
    {
        return { ok: false, reason: verdict === "publish" || verdict === "republish" ? "missing" : verdict };
    }

    const rows = await myInstallations(config);
    const installed = new Map<string, SourceKind>(rows.map((row) => [row.manifest.id, row.source === undefined ? undefined : { kind: row.source.kind }]));
    const names = new Map(rows.map((row) => [row.manifest.id, row.manifest.name]));
    const apps = marketAppsVerdict(agent.config, installed);

    // ⚠ 빼야 할 앱은 화면이 이름으로 보인다. 이름은 올리는 사람이 추가한 줄에서 읽고, 추가하지 않은 앱은 번호다
    if (!apps.ok)
    {
        return apps.reason === "apps-unset" ? apps : { ...apps, apps: apps.apps.map((app) => ({ ...app, name: names.get(app.id) ?? app.id })) };
    }

    const listing = await config.store.submitMarketVersion(config.tenantId, {
        id: randomUUID(),
        agentId,
        publishedBy: publisher,
        version: agent.version,
        // ⚠ 명령 훅은 걷어 저장한다(2026-11-23 보안 리뷰). 받은 사람의 턴은 어차피 싣지 않지만(`runsCommandHooks`) 다른 조직이 읽는 줄에 남기지 않는다
        config: { ...agent.config, hooks: [] },
        categories: marketCategoriesOf(categories),
        now: now.toISOString(),
    });

    return listing === undefined ? { ok: false, reason: "missing" } : { ok: true, listing };
};

/** 내 마켓 게시본을 거둔다. 이미 고용한 에이전트는 그 버전으로 계속 돈다. 남의 게시본 · 운영의 게시본 · 없는 게시본은 `undefined` 다 */
export const withdrawFromMarket = async (listingId: string, config: KernelConfig, now: Date = new Date()): Promise<MarketListing | undefined> =>
{
    const listing = await config.store.getMarketListing(listingId);

    return listing === undefined || !isMine(listing, config) ? undefined : config.store.withdrawMarketListing(config.tenantId, listingId, now.toISOString());
};

/** 탐색의 마켓 게시본. 모든 조직에 서 있는 줄이고, 내가 올린 줄은 `mine` 이다. 사람 없이 부르면 비어 있다 */
export const marketListings = async (config: KernelConfig): Promise<ReadonlyArray<MarketEntry>> =>
{
    if (hirerOf(config) === undefined)
    {
        return [];
    }

    const [listings, nameOf] = await Promise.all([config.store.listMarketListings({ standing: true }), publisherNames(config.store)]);

    return listings.map((listing) => entryOf(listing, nameOf(listing), isMine(listing, config)));
};

export interface MarketApp
{
    readonly id: string;
    readonly name: string;
    /** 부른 사람이 추가한 앱인가. 추가하지 않은 앱은 턴에 실리지 않는다 */
    readonly added: boolean;
}

export interface MarketView
{
    readonly entry: MarketEntry;
    /** 보이는 버전의 설정. 서 있는 버전이고, 내가 올린 줄이 아직 서지 않았으면 마지막으로 올린 버전이다 */
    readonly config: AgentConfig;
    /** 이 에이전트가 쓰는 앱과 내가 추가했는지. 이름은 내가 추가한 줄에서만 읽는다(올린 사람의 설치는 읽지 않는다) */
    readonly apps: ReadonlyArray<MarketApp>;
    /** 고용할 수 있는가(서 있는 줄) */
    readonly hireable: boolean;
}

/**
 * 고용 화면이 볼 마켓 게시본. 서 있는 줄은 누구에게나 보이고, 서지 않은 줄(심사 중 · 거절 · 거둠)은 올린 사람에게만 보인다. 없으면 `undefined` 다(창구는 404).
 */
export const marketListingView = async (listingId: string, config: KernelConfig): Promise<MarketView | undefined> =>
{
    const listing = await config.store.getMarketListing(listingId);

    if (hirerOf(config) === undefined || listing === undefined || (!standsInMarket(listing) && !isMine(listing, config)))
    {
        return undefined;
    }

    const shown = listing.version ?? listing.latestVersion;
    const [version, nameOf, installed] = await Promise.all([config.store.getMarketVersion(listingId, shown), publisherNames(config.store), myInstallations(config)]);

    if (version === undefined)
    {
        return undefined;
    }

    const mine = new Map(installed.map((row) => [row.manifest.id, row.manifest.name]));
    const apps = (version.config.apps ?? []).map((id): MarketApp => ({ id, name: mine.get(id) ?? id, added: mine.has(id) }));

    return { entry: entryOf(listing, nameOf(listing), isMine(listing, config)), config: version.config, apps, hireable: standsInMarket(listing) };
};

/**
 * 마켓 게시본으로 고용한다. 사본 없이 서 있는 버전을 가리키고 고용한 사람이 주인이다. 조직을 가리지 않는다. 서 있지 않거나 사람 없이 부르면 `undefined` 다.
 */
export const hireMarketListing = async (listingId: string, spec: Omit<DeploymentSpec, "agentVersion">, config: KernelConfig, now: Date = new Date()): Promise<AgentInstance | undefined> =>
{
    const listing = await config.store.getMarketListing(listingId);

    if (listing === undefined || listing.version === undefined || !canHireMarketListing(config.principal, listing))
    {
        return undefined;
    }

    return seatInstance({ marketListingId: listingId, agentVersion: listing.version }, listing.name, spec, config, now);
};

/** 심사를 기다리는 줄 하나. 심사할 버전의 설정과 올린 쪽의 이름을 싣는다 */
export interface MarketReviewItem
{
    readonly entry: MarketEntry;
    readonly version: number;
    readonly config: AgentConfig;
    readonly submittedAt: string;
    /** 앞서 통과해 서 있는 버전. 새 버전의 심사면 있다 */
    readonly standing?: number;
}

export type MarketReviewOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 };

/** 심사를 기다리는 마켓 게시본. 심사자만 본다 */
export const marketReviewQueue = async (config: KernelConfig, env: NodeJS.ProcessEnv = process.env): Promise<MarketReviewOutcome<ReadonlyArray<MarketReviewItem>>> =>
{
    if (!isMarketReviewer(config, env))
    {
        return { ok: false, reason: "심사자만 볼 수 있어요.", status: 403 };
    }

    const [listings, nameOf] = await Promise.all([config.store.listMarketListings({ inReview: true }), publisherNames(config.store)]);
    const items = await Promise.all(listings.map(async (listing): Promise<ReadonlyArray<MarketReviewItem>> =>
    {
        const pending = pendingMarketVersion(listing);
        const version = pending === undefined ? undefined : await config.store.getMarketVersion(listing.id, pending);

        return version === undefined ? [] : [{
            entry: { ...entryOf(listing, nameOf(listing), false), name: version.config.name, ...(version.config.description === undefined ? {} : { description: version.config.description }) },
            version: version.version,
            config: version.config,
            submittedAt: version.submittedAt,
            ...(listing.version === undefined ? {} : { standing: listing.version }),
        }];
    }));

    return { ok: true, value: items.flat() };
};

/** 심사. 심사 중인 마지막 버전을 통과시키거나 거절한다. 거절에는 이유가 있어야 하고, 올린 사람 자신은 정하지 못한다(403) */
export const decideMarketListing = async (
    listingId: string,
    decision: { readonly review: Exclude<MarketReview, "in_review">; readonly reason?: string },
    config: KernelConfig,
    now: Date = new Date(),
    env: NodeJS.ProcessEnv = process.env,
): Promise<MarketReviewOutcome<MarketListing>> =>
{
    const person = personOf(config);

    if (person === undefined || !isMarketReviewer(config, env))
    {
        return { ok: false, reason: "심사자만 정할 수 있어요.", status: 403 };
    }

    const reason = rejectReasonOf(decision.reason);

    if (decision.review === "rejected" && reason === undefined)
    {
        return { ok: false, reason: "거절하는 이유를 적어 주세요.", status: 400 };
    }

    const listing = await config.store.getMarketListing(listingId);
    const pending = listing === undefined ? undefined : pendingMarketVersion(listing);

    if (listing === undefined)
    {
        return { ok: false, reason: "마켓에 올라온 에이전트를 찾지 못했어요.", status: 404 };
    }

    if (listing.publisher.kind === "person" && listing.publisher.userId === person.userId)
    {
        return { ok: false, reason: "내가 올린 에이전트는 심사할 수 없어요.", status: 403 };
    }

    if (pending === undefined)
    {
        return { ok: false, reason: "이미 심사한 에이전트예요.", status: 409 };
    }

    const decided = await config.store.decideMarketVersion(listingId, pending, { review: decision.review, by: person.userId, now: now.toISOString(), ...(decision.review === "rejected" && reason !== undefined ? { reason } : {}) });

    if (decided === undefined)
    {
        return { ok: false, reason: "마켓에 올라온 에이전트를 찾지 못했어요.", status: 404 };
    }

    return decided === "not-in-review" ? { ok: false, reason: "이미 심사한 에이전트예요.", status: 409 } : { ok: true, value: decided };
};

/**
 * 운영의 마켓 게시본을 맞춘다(`operator-agents.ts`). 서버가 뜰 때 한 번 호출하고 멱등이다: 열쇠마다 한 줄이고 설정이 바뀌었을 때만 새 버전을 더한다.
 * 코드에서 지운 열쇠의 게시본은 거둔다(이미 고용한 에이전트는 그 버전으로 돈다).
 * 실패는 로그만 남긴다(탐색에 운영의 줄이 서지 않을 뿐이다).
 */
export const ensureOperatorListings = async (store: Store, now: Date, agents: ReadonlyArray<OperatorAgent> = OPERATOR_AGENTS): Promise<ReadonlyArray<MarketListing>> =>
{
    const made: Array<MarketListing> = [];

    await store.withdrawOperatorListings(agents.map((entry) => entry.key), now.toISOString());

    for (const entry of agents)
    {
        made.push(await store.syncOperatorListing({ id: randomUUID(), key: entry.key, config: entry.config, categories: entry.categories, now: now.toISOString() }));
    }

    return made;
};

export interface HiredMarket
{
    readonly entry: MarketEntry;
    /** 고용한 에이전트가 지금 도는 버전 */
    readonly version: number;
    /** 「새 버전」. 심사를 통과해 서 있는 버전이 더 새것이면 그 번호다 */
    readonly newer?: number;
}

/** 마켓 게시본으로 고용한 에이전트의 게시본과 새 버전. 내 것이 아니거나 마켓 게시본으로 고용하지 않았으면 `undefined` 다 */
export const hiredMarket = async (instance: AgentInstance, config: KernelConfig): Promise<HiredMarket | undefined> =>
{
    if (instance.marketListingId === undefined || instance.agentVersion === undefined || !ownsInstance(config.principal, instance))
    {
        return undefined;
    }

    const [listing, nameOf] = await Promise.all([config.store.getMarketListing(instance.marketListingId), publisherNames(config.store)]);
    const newer = listing === undefined ? undefined : newerMarketVersion(instance, listing);

    return listing === undefined ? undefined : { entry: entryOf(listing, nameOf(listing), isMine(listing, config)), version: instance.agentVersion, ...(newer === undefined ? {} : { newer }) };
};
