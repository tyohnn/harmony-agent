import { createHash, randomBytes } from "node:crypto";

import {
    authOfStatus,
    catalogConnector,
    challengeMatches,
    challengeUrl,
    CONNECTOR_CATALOG,
    connectorKey,
    connectorManifest,
    fillUrl,
    hasEventsCapability,
    ownsConnector,
    platformSecretEnv,
    readConnectorRegistration,
    readChallengeBase,
    readPublisher,
    scannedTool,
    toolIssues,
    type Connector,
    type ConnectorScan,
    type Publisher,
    type ScanIssue,
    type ScannedTool,
} from "@os-playground/apps";
import type { Store } from "@os-playground/agents";

import { listAllTools } from "./app-catalog";
import { probe } from "./app-auth/discovery";
import { getChallenge } from "./app-auth/http";
import { getApp } from "./apps";
import { personOf, type KernelConfig } from "./config";
import { connectorBearer, rejectConnectorToken } from "./connector-auth";
import { withAppClient, type BearerSource } from "./mcp-client";

/**
 * 커넥터 등록부와 기본 카탈로그(7c-1). 원격 MCP 서버를 주소로 등록하고 두드려 스캔한다. 조직에 스킬 없는 앱으로 설치하는 쪽은
 *    `connector-installs.ts` 다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
 *
 * ⚠ **커넥터 · 프로필 · 스캔은 전역 표다.** 설치 · 동의 · 금고는 지금처럼 호출한 조직(`config.tenantId`)의 표에 둔다.
 * ⚠ **기본 카탈로그는 처음 읽을 때 한 번 넣는다**(`ensureCatalog`). DB 마다 한 번이고, 같은 주소나 슬러그를 이미 개발자가 들고 있으면 덮지 않는다.
 * ⚠ **스캔은 사람이 누를 때만 실행된다.** 카탈로그를 넣을 때 바깥 서버를 두드리지 않는다(테스트와 오프라인 개발이 바깥에 닿지 않는다).
 * ⚠ **도메인 소유 확인의 토큰은 (프로필, 정준 주소)로 항상 같다.** 비밀이 아니어도 된다. 다른 프로필의 토큰과 다르기만 하면 그 도메인에 파일을 둘 수
 *    있는 쪽이 누구인지 가린다. 확인을 지나면 주인이 그 프로필로 바뀐다(같은 주소를 둘이 등록하면 확인한 쪽이 가져간다).
 * ⚠ 운영 커넥터의 클라이언트 번호는 `KERNEL_OAUTH_CLIENT_<슬러그>`, 비밀은 `KERNEL_OAUTH_SECRET_<슬러그>` 에서 읽는다. 개발자의 커넥터는 비밀을 쓰지 못한다.
 */
const SCAN_TIMEOUT_MS = 8_000;

// ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 DB 마다 한 번만 넣는다. 실패하면 삭제해 다음 호출이 다시 넣는다
const holder = globalThis as typeof globalThis & { osPlaygroundCatalog?: WeakMap<Store, Promise<void>> };

/** 운영의 클라이언트 번호들. 환경 변수 `KERNEL_OAUTH_CLIENT_<슬러그>` 에서 읽는다 */
const platformClientIds = (env: NodeJS.ProcessEnv): Readonly<Record<string, string>> =>
    Object.fromEntries(CONNECTOR_CATALOG.flatMap((entry) =>
    {
        const value = env[platformSecretEnv(entry.slug).replace("_SECRET_", "_CLIENT_")];

        return value === undefined || value === "" ? [] : [[entry.slug, value]];
    }));

const seed = async (store: Store, now: Date, env: NodeJS.ProcessEnv): Promise<void> =>
{
    const clientIds = platformClientIds(env);

    for (const entry of CONNECTOR_CATALOG)
    {
        const wanted = catalogConnector(entry, now.toISOString(), clientIds);
        const existing = await store.getConnector(wanted.id);

        if (existing !== undefined && existing.owner.kind !== "platform")
        {
            continue;
        }

        // 카탈로그의 줄이 바뀌면 따라간다. 이미 같은 줄이면 적지 않는다(고친 때를 흔들지 않는다)
        const same = existing !== undefined && JSON.stringify({ ...existing, createdAt: undefined, updatedAt: undefined }) === JSON.stringify({ ...wanted, now: undefined, createdAt: undefined, updatedAt: undefined });

        if (!same)
        {
            await store.saveConnector(wanted);
        }
    }
};

/** 기본 카탈로그를 DB 에 넣는다. DB 마다 한 번이다 */
export const ensureCatalog = async (config: Pick<KernelConfig, "store">, now: Date = new Date(), env: NodeJS.ProcessEnv = process.env): Promise<void> =>
{
    holder.osPlaygroundCatalog ??= new WeakMap();

    const started = holder.osPlaygroundCatalog.get(config.store) ?? seed(config.store, now, env).catch((error: unknown) =>
    {
        holder.osPlaygroundCatalog?.delete(config.store);
        throw error;
    });

    holder.osPlaygroundCatalog.set(config.store, started);
    await started;
};

/** 호출한 사람의 개발자 프로필. 사람이 아니거나 프로필이 없으면 `undefined` 다 */
export const myPublisher = async (config: KernelConfig): Promise<Publisher | undefined> =>
{
    const person = personOf(config);

    return person === undefined ? undefined : config.store.publisherOfUser(person.userId);
};

export type PublisherResult = { readonly ok: true; readonly publisher: Publisher } | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 };

/** 호출한 사람의 개발자 프로필을 만들거나 고친다 */
export const savePublisherProfile = async (input: unknown, config: KernelConfig, now: Date = new Date()): Promise<PublisherResult> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return { ok: false, reason: "사람만 개발자 프로필을 만들 수 있어요.", status: 403 };
    }

    const read = readPublisher(input);

    if (!read.ok)
    {
        return { ok: false, reason: read.reason, status: 400 };
    }

    const existing = await config.store.publisherOfUser(person.userId);
    const saved = await config.store.savePublisher({ id: existing?.id ?? crypto.randomUUID(), userId: person.userId, ...read.value, now: now.toISOString() });

    return saved.ok ? { ok: true, publisher: saved.publisher } : { ok: false, reason: "이 사람은 이미 개발자 프로필이 있어요.", status: 400 };
};

/** 도메인 소유 확인의 토큰. (프로필, 정준 주소)로 항상 같다 */
export const challengeToken = (publisherId: string, url: string): string =>
    `osp-${createHash("sha256").update(`os-playground/connector-challenge\u0000${publisherId}\u0000${connectorKey(url) ?? url}`).digest("hex").slice(0, 40)}`;

const hasWidget = (tools: ReadonlyArray<ScannedTool>): boolean => tools.some((tool) => tool.widget);

/** 커넥터 주인이 맺은 연결이 있으면 그 토큰을 대 주는 곳. 맺지 않았으면 `undefined` 라 지금처럼 조직의 금고로 간다 */
const developerSource = async (connector: Connector, config: KernelConfig, now: Date): Promise<BearerSource | undefined> =>
{
    if (connector.owner.kind !== "publisher" || (await config.store.getConnectorConnection(connector.id, connector.owner.publisherId))?.sealed === undefined)
    {
        return undefined;
    }

    return { bearer: (force) => connectorBearer(connector, config, { force, now }), rejected: () => rejectConnectorToken(connector, config, now) };
};

/**
 * 커넥터를 두드려 스캔한다. 토큰 없이 두드려 401 이면 OAuth 이고, 답하면 도구 목록과 능력을 읽는다. 커넥터 주인이 콘솔에서 연결을 맺었으면
 * (`connector-auth.ts`) 그 토큰으로, 아니고 그 조직이 이 커넥터를 설치해 연결했으면 금고의 토큰으로 도구까지 읽는다.
 *
 * ⚠ **개발자의 토큰은 커넥터에 등록한 주소로만 나간다.** 개발자의 연결이 있으면 호출한 조직의 설치 줄을 보지 않는다. 조직이 같은 번호로 다른 주소의
 *    앱을 설치해 두었어도 그 주소로 개발자의 토큰을 담지 않기 위해서다(조직을 넘는 자격이 조직이 정한 곳으로 새지 않게).
 *
 * ⚠ 주소 프레임이면 변수를 비운 주소로 두드린다. 필수 변수가 있으면 두드리지 못해 닿지 않음으로 적는다.
 */
export const scanConnector = async (connector: Connector, config: KernelConfig, now: Date = new Date()): Promise<ConnectorScan> =>
{
    const developer = await developerSource(connector, config, now);
    const installed = developer === undefined ? await getApp(connector.slug, config) : undefined;
    const filled = fillUrl(connector, {});
    const url = installed?.server.url ?? (filled.ok ? filled.url : undefined);
    const base = { connectorId: connector.id, at: now.toISOString() };

    if (url === undefined)
    {
        return { ...base, reachable: false, auth: "unknown", listed: false, tools: [], events: false, issues: [{ kind: "unreachable" }] };
    }

    const probed = await probe(url);
    const auth = authOfStatus(probed.status);
    const manifest = installed ?? connectorManifest(connector, url);

    if (auth === "unknown")
    {
        return { ...base, reachable: false, auth, listed: false, tools: [], events: false, issues: [{ kind: "unreachable" }] };
    }

    try
    {
        const read = await withAppClient(manifest, config, async (session) => ({ tools: await listAllTools(session.client), capabilities: await session.capabilities() }), SCAN_TIMEOUT_MS, developer);
        const tools = read.tools.map((tool) => scannedTool(tool));

        return { ...base, reachable: true, auth, listed: true, tools, events: hasEventsCapability(read.capabilities), issues: toolIssues(tools) };
    }
    catch
    {
        const issues: ReadonlyArray<ScanIssue> = auth === "oauth" ? [] : [{ kind: "unreachable" }];

        return { ...base, reachable: true, auth, listed: false, tools: [], events: false, issues };
    }
};

type ChallengeCheck = { readonly result: "held" | "missing" | "unreadable"; readonly where: string | undefined };

/** 커넥터의 도전 주소에 그 주인의 토큰이 있는가. 토큰이 다른 문자열이면 없는 것이고, 지금 읽지 못했으면 그대로 알린다 */
const checkChallenge = async (connector: Connector, publisherId: string, base: string | undefined): Promise<ChallengeCheck> =>
{
    const where = challengeUrl(connector.url, base);
    const read = where === undefined ? { kind: "missing" as const } : await getChallenge(where);

    if (read.kind !== "body")
    {
        return { result: read.kind, where };
    }

    return { result: challengeMatches(read.body, challengeToken(publisherId, connector.url)) ? "held" : "missing", where };
};

/**
 * 스캔하고 DB 에 덧붙인다. 두드릴 수 없었으면 커넥터를 `broken` 으로, 다시 닿으면 원래 상태로 실행한다.
 *
 * ⚠ 한 번 확인한 개발자의 커넥터는 닿을 때마다 도메인도 다시 확인한다(제출할 때 · 하루 한 번의 다시 스캔 · 「다시 스캔」). 토큰이 그대로면 확인한 때를
 *    지금으로 고치고, 없으면(넘겨주기 · 4xx · 다른 문자열) `registered` 로 실행한다. 지금 읽지 못했으면(5xx · 늦음) 확인을 그대로 둔다.
 * ⚠ 확인이 풀려도 `verifiedAt` 은 남긴다. 한 번 확인한 프로필의 커넥터를 같은 호스트를 쥔 남이 가져가지 못하게 하는 표지다(`verifyConnector`).
 */
export const rescanConnector = async (connectorId: string, config: KernelConfig, now: Date = new Date()): Promise<ConnectorScan | undefined> =>
{
    const connector = await config.store.getConnector(connectorId);

    if (connector === undefined)
    {
        return undefined;
    }

    const scan = await scanConnector(connector, config, now);
    const recheck = scan.reachable && connector.owner.kind === "publisher" && connector.verifiedAt !== undefined
        ? (await checkChallenge(connector, connector.owner.publisherId, connector.challengeBase)).result
        : undefined;
    const status = !scan.reachable
        ? "broken"
        : connector.owner.kind === "platform" || recheck === "held" || (recheck === "unreadable" && connector.status !== "registered") ? "verified" : "registered";
    const verifiedAt = recheck === "held" ? now.toISOString() : connector.verifiedAt;

    if (status !== connector.status || verifiedAt !== connector.verifiedAt)
    {
        await config.store.saveConnector({ ...connector, status, ...(verifiedAt === undefined ? {} : { verifiedAt }), now: now.toISOString() });
    }

    return config.store.addConnectorScan(scan);
};

export type RegisterResult =
    | { readonly ok: true; readonly connector: Connector; readonly scan?: ConnectorScan }
    | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 409; readonly claimable?: string };

/**
 * 개발자가 커넥터를 등록한다. 프로필이 있어야 하고, 주소 하나에 커넥터 하나다. 등록하면 바로 한 번 스캔한다.
 *
 * ⚠ 같은 주소를 다른 프로필이 확인하지 않은 채 들고 있으면 `claimable` 로 답한다. 도메인을 확인하면 이쪽이 가져간다(`verifyConnector`).
 */
export const registerConnector = async (input: unknown, config: KernelConfig, now: Date = new Date()): Promise<RegisterResult> =>
{
    const publisher = await myPublisher(config);

    if (publisher === undefined)
    {
        return { ok: false, reason: "개발자 프로필을 먼저 만들어 주세요.", status: 403 };
    }

    const read = readConnectorRegistration(input);

    if (!read.ok)
    {
        return { ok: false, reason: read.reason, status: 400 };
    }

    await ensureCatalog(config, now);

    const existing = await config.store.connectorByUrl(read.value.url);

    if (existing !== undefined)
    {
        if (ownsConnector(existing, publisher.id))
        {
            return { ok: true, connector: existing };
        }

        return existing.owner.kind === "publisher" && existing.verifiedAt === undefined
            ? { ok: false, reason: "다른 개발자가 등록했지만 아직 도메인을 확인하지 않은 주소예요. 도메인을 확인하면 가져올 수 있어요.", status: 409, claimable: existing.id }
            : { ok: false, reason: "이미 등록된 주소예요.", status: 409 };
    }

    const saved = await config.store.saveConnector({
        id: `conn_${randomBytes(9).toString("base64url").toLowerCase().replace(/[^a-z0-9]/g, "")}`,
        slug: read.value.slug,
        name: read.value.name,
        ...(read.value.description === undefined || read.value.description === "" ? {} : { description: read.value.description }),
        url: read.value.url,
        owner: { kind: "publisher", publisherId: publisher.id },
        auth: { type: "none" },
        ...(read.value.category === undefined || read.value.category === "" ? {} : { category: read.value.category }),
        ...(read.value.docsUrl === undefined || read.value.docsUrl === "" ? {} : { docsUrl: read.value.docsUrl }),
        status: "registered",
        now: now.toISOString(),
    });

    if (!saved.ok)
    {
        return { ok: false, reason: saved.reason === "slug-taken" ? "이미 쓰는 슬러그예요. 다른 슬러그를 적어 주세요." : "이미 등록된 주소예요.", status: 409 };
    }

    const scan = await rescanConnector(saved.connector.id, config, now);
    const latest = (await config.store.getConnector(saved.connector.id)) ?? saved.connector;
    const auth = scan?.auth === "oauth" ? { type: "oauth" as const } : latest.auth;
    const connector = auth === latest.auth ? latest : await config.store.saveConnector({ ...latest, auth, now: now.toISOString() }).then((result) => (result.ok ? result.connector : latest));

    return { ok: true, connector, ...(scan === undefined ? {} : { scan }) };
};

export type VerifyResult = { readonly ok: true; readonly connector: Connector } | { readonly ok: false; readonly reason: string; readonly status: 403 | 404 | 422 };

/**
 * 도메인 소유를 확인한다. 도전 주소(선택하지 않았으면 MCP 서버의 origin)의 `/.well-known/os-playground-challenge` 가 이 프로필의 토큰을 문자열 그대로
 * 돌려주면 확인됨이다. 도전 주소는 MCP 호스트이거나 그 상위 호스트의 https origin 이어야 한다(`readChallengeBase`). 확인을 지난 도전 주소는 커넥터에
 * 남아 다시 확인할 때도 쓴다.
 *
 * ⚠ 다른 프로필이 확인하지 않은 채 들고 있던 커넥터면 확인한 이 프로필로 주인이 바뀐다. 한 번이라도 확인한 남의 커넥터(확인이 풀렸어도)와 운영 커넥터는
 *    가져오지 못한다.
 */
export const verifyConnector = async (connectorId: string, input: { readonly base?: string }, config: KernelConfig, now: Date = new Date()): Promise<VerifyResult> =>
{
    const publisher = await myPublisher(config);
    const connector = await config.store.getConnector(connectorId);

    if (connector === undefined)
    {
        return { ok: false, reason: "커넥터를 찾지 못했어요.", status: 404 };
    }

    if (publisher === undefined || connector.owner.kind === "platform" || (!ownsConnector(connector, publisher.id) && connector.verifiedAt !== undefined))
    {
        return { ok: false, reason: "이 커넥터의 도메인을 확인할 수 없어요.", status: 403 };
    }

    // 도전 주소를 보내지 않으면 저장한 것을 잇고, 빈 문자열이면 서버 주소로 돌아간다
    const given = (input.base ?? connector.challengeBase ?? "").trim();
    const base = given === "" ? undefined : readChallengeBase(connector.url, given);

    if (base !== undefined && !base.ok)
    {
        return { ok: false, reason: base.reason, status: 422 };
    }

    const origin = base?.ok === true ? base.origin : undefined;
    const held = await checkChallenge(connector, publisher.id, origin);

    if (held.result !== "held")
    {
        return { ok: false, reason: held.result === "unreadable" ? `${held.where ?? "토큰을 둘 주소"}를 읽지 못했어요. 잠시 뒤 다시 해 주세요.` : `${held.where ?? "토큰을 둘 주소"}에서 토큰을 찾지 못했어요. 파일을 업로드했는지 확인해 주세요.`, status: 422 };
    }

    const { challengeBase: _base, ...rest } = connector;
    const saved = await config.store.saveConnector({
        ...rest,
        ...(origin === undefined ? {} : { challengeBase: origin }),
        owner: { kind: "publisher", publisherId: publisher.id },
        status: "verified",
        verifiedAt: now.toISOString(),
        now: now.toISOString(),
    });

    return saved.ok ? { ok: true, connector: saved.connector } : { ok: false, reason: "커넥터를 적지 못했어요.", status: 422 };
};
