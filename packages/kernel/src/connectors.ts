import { createHash, randomBytes } from "node:crypto";

import {
    authOfStatus,
    canonicalResource,
    catalogConnector,
    challengeMatches,
    challengeUrl,
    CONNECTOR_CATALOG,
    connectorKey,
    connectorManifest,
    connectMethods,
    fillUrl,
    hasEventsCapability,
    ORG_HOLDER,
    ownsConnector,
    platformSecretEnv,
    readConnectorRegistration,
    readPublisher,
    scannedTool,
    sealContext,
    toolIssues,
    validHolder,
    type Connector,
    type CredentialHolder,
    type ConnectorScan,
    type Publisher,
    type ScanIssue,
    type ScannedTool,
} from "@os-playground/apps";
import { canConnectHolder } from "@os-playground/collab";
import { type Store } from "@os-playground/ledger";

import { listAllTools } from "./app-catalog";
import { installWithConsent } from "./app-consent";
import { probe } from "./app-auth/discovery";
import { getText } from "./app-auth/http";
import { openVault, sealJson } from "./app-auth/credentials";
import { rosterOf } from "./access";
import { getApp } from "./apps";
import { ensureTenant, personOf, type KernelConfig } from "./config";
import { withAppClient } from "./mcp-client";

/**
 * 커넥터 등록부와 기본 카탈로그(7c-1). 원격 MCP 서버를 주소로 등록하고, 두드려 스캔하고, 조직에 스킬 없는 앱으로 설치한다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
 *
 * ⚠ **커넥터 · 프로필 · 스캔은 전역 표다.** 설치 · 동의 · 금고는 지금처럼 부른 조직(`config.tenantId`)의 표에 둔다.
 * ⚠ **기본 카탈로그는 처음 읽을 때 한 번 넣는다**(`ensureCatalog`). 장부마다 한 번이고, 같은 주소나 슬러그를 이미 개발자가 들고 있으면 덮지 않는다.
 * ⚠ **스캔은 사람이 누를 때만 돈다.** 카탈로그를 넣을 때 바깥 서버를 두드리지 않는다(테스트와 오프라인 개발이 바깥에 닿지 않는다).
 * ⚠ **도메인 소유 확인의 토큰은 (프로필, 정준 주소)로 늘 같다.** 비밀이 아니어도 된다. 다른 프로필의 토큰과 다르기만 하면 그 도메인에 파일을 둘 수
 *    있는 쪽이 누구인지 가린다. 확인을 지나면 주인이 그 프로필로 바뀐다(같은 주소를 둘이 등록하면 확인한 쪽이 가져간다).
 * ⚠ API 키는 금고에 `token` 종류로 봉인하고 커널 밖으로 내지 않는다. 화면 · 모델에 가는 것은 `Authorization` 값뿐이다(`bearerFor`).
 * ⚠ 운영 커넥터의 클라이언트 번호는 `KERNEL_OAUTH_CLIENT_<슬러그>`, 비밀은 `KERNEL_OAUTH_SECRET_<슬러그>` 에서 읽는다. 개발자의 커넥터는 비밀을 쓰지 못한다.
 */
const SCAN_TIMEOUT_MS = 8_000;

// ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 장부마다 한 번만 넣는다. 실패하면 지워 다음 부름이 다시 넣는다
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

/** 기본 카탈로그를 장부에 넣는다. 장부마다 한 번이다 */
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

/** 부른 사람의 개발자 프로필. 사람이 아니거나 프로필이 없으면 `undefined` 다 */
export const myPublisher = async (config: KernelConfig): Promise<Publisher | undefined> =>
{
    const person = personOf(config);

    return person === undefined ? undefined : config.store.publisherOfUser(person.userId);
};

export type PublisherResult = { readonly ok: true; readonly publisher: Publisher } | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 };

/** 부른 사람의 개발자 프로필을 만들거나 고친다 */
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

/** 도메인 소유 확인의 토큰. (프로필, 정준 주소)로 늘 같다 */
export const challengeToken = (publisherId: string, url: string): string =>
    `osp-${createHash("sha256").update(`os-playground/connector-challenge\u0000${publisherId}\u0000${connectorKey(url) ?? url}`).digest("hex").slice(0, 40)}`;

const hasWidget = (tools: ReadonlyArray<ScannedTool>): boolean => tools.some((tool) => tool.widget);

/**
 * 커넥터를 두드려 스캔한다. 토큰 없이 두드려 401 이면 OAuth 이고, 답하면 도구 목록과 능력을 읽는다. 그 조직이 이 커넥터를 설치해 연결했으면
 * 금고의 토큰으로 도구까지 읽는다.
 *
 * ⚠ 주소 틀이면 변수를 비운 주소로 두드린다. 필수 변수가 있으면 두드리지 못해 닿지 않음으로 적는다.
 */
export const scanConnector = async (connector: Connector, config: KernelConfig, now: Date = new Date()): Promise<ConnectorScan> =>
{
    const installed = await getApp(connector.slug, config);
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
        const read = await withAppClient(manifest, config, async (session) => ({ tools: await listAllTools(session.client), capabilities: await session.capabilities() }), SCAN_TIMEOUT_MS);
        const tools = read.tools.map((tool) => scannedTool(tool));

        return { ...base, reachable: true, auth, listed: true, tools, events: hasEventsCapability(read.capabilities), issues: toolIssues(tools) };
    }
    catch
    {
        const issues: ReadonlyArray<ScanIssue> = auth === "oauth" ? [] : [{ kind: "unreachable" }];

        return { ...base, reachable: true, auth, listed: false, tools: [], events: false, issues };
    }
};

/** 스캔하고 장부에 덧붙인다. 두드릴 수 없었으면 커넥터를 `broken` 으로, 다시 닿으면 원래 상태로 돌린다 */
export const rescanConnector = async (connectorId: string, config: KernelConfig, now: Date = new Date()): Promise<ConnectorScan | undefined> =>
{
    const connector = await config.store.getConnector(connectorId);

    if (connector === undefined)
    {
        return undefined;
    }

    const scan = await scanConnector(connector, config, now);
    const status = !scan.reachable ? "broken" : connector.verifiedAt !== undefined || connector.owner.kind === "platform" ? "verified" : "registered";

    if (status !== connector.status)
    {
        await config.store.saveConnector({ ...connector, status, now: now.toISOString() });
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
        return { ok: false, reason: saved.reason === "slug-taken" ? "이미 쓰는 슬러그예요. 다른 슬러그를 골라 주세요." : "이미 등록된 주소예요.", status: 409 };
    }

    const scan = await rescanConnector(saved.connector.id, config, now);
    const latest = (await config.store.getConnector(saved.connector.id)) ?? saved.connector;
    const auth = scan?.auth === "oauth" ? { type: "oauth" as const } : latest.auth;
    const connector = auth === latest.auth ? latest : await config.store.saveConnector({ ...latest, auth, now: now.toISOString() }).then((result) => (result.ok ? result.connector : latest));

    return { ok: true, connector, ...(scan === undefined ? {} : { scan }) };
};

export type VerifyResult = { readonly ok: true; readonly connector: Connector } | { readonly ok: false; readonly reason: string; readonly status: 403 | 404 | 422 };

/**
 * 도메인 소유를 확인한다. 커넥터 호스트의 `/.well-known/os-playground-challenge` 가 이 프로필의 토큰을 글 그대로 돌려주면 확인됨이다.
 *
 * ⚠ 다른 프로필이 확인하지 않은 채 들고 있던 커넥터면 확인한 이 프로필로 주인이 바뀐다. 이미 확인한 남의 커넥터와 운영 커넥터는 가져오지 못한다.
 */
export const verifyConnector = async (connectorId: string, config: KernelConfig, now: Date = new Date()): Promise<VerifyResult> =>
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

    const where = challengeUrl(connector.url);
    const body = where === undefined ? "" : await getText(where);

    if (!challengeMatches(body, challengeToken(publisher.id, connector.url)))
    {
        return { ok: false, reason: `${where ?? "도전 주소"} 에서 이 프로필의 토큰을 찾지 못했어요.`, status: 422 };
    }

    const saved = await config.store.saveConnector({ ...connector, owner: { kind: "publisher", publisherId: publisher.id }, status: "verified", verifiedAt: now.toISOString(), now: now.toISOString() });

    return saved.ok ? { ok: true, connector: saved.connector } : { ok: false, reason: "커넥터를 적지 못했어요.", status: 422 };
};

/** 스토어의 커넥터 한 줄. 이 조직에 설치했는지와, 부른 사람의 커넥터인지 함께 싣는다 */
export interface StoreConnector
{
    readonly connector: Connector;
    readonly scan?: ConnectorScan;
    readonly installed: boolean;
    readonly mine: boolean;
    readonly methods: ReadonlyArray<"oauth" | "api_key">;
}

const storeRow = async (connector: Connector, config: KernelConfig, publisher: Publisher | undefined): Promise<StoreConnector> =>
{
    const [scan, installation] = await Promise.all([config.store.latestConnectorScan(connector.id), config.store.getAppInstallation(config.tenantId, connector.slug)]);

    return {
        connector,
        ...(scan === undefined ? {} : { scan }),
        installed: installation?.source?.kind === "connector" && installation.source.connectorId === connector.id,
        mine: ownsConnector(connector, publisher?.id),
        methods: connectMethods(connector.auth),
    };
};

/**
 * 스토어의 커넥터 탭. 운영 카탈로그와 부른 사람이 등록한 커넥터다. 다른 개발자의 커넥터는 묶음으로 제출해 게시해야 스토어에 선다(7c-3 · 7c-4).
 */
export const storeConnectors = async (config: KernelConfig): Promise<ReadonlyArray<StoreConnector>> =>
{
    await ensureCatalog(config);

    const publisher = await myPublisher(config);
    const platform = await config.store.listConnectors({ owner: { kind: "platform" } });
    const mine = publisher === undefined ? [] : await config.store.listConnectors({ owner: { kind: "publisher", publisherId: publisher.id } });

    return Promise.all([...platform, ...mine].map((connector) => storeRow(connector, config, publisher)));
};

/** 커넥터 하나. 부른 사람이 볼 수 없는(남의 개발자) 커넥터는 없는 것으로 답한다 */
export const storeConnector = async (slug: string, config: KernelConfig): Promise<StoreConnector | undefined> =>
{
    await ensureCatalog(config);

    const [connector, publisher] = await Promise.all([config.store.connectorBySlug(slug), myPublisher(config)]);

    if (connector === undefined || (connector.owner.kind === "publisher" && !ownsConnector(connector, publisher?.id)))
    {
        return undefined;
    }

    return storeRow(connector, config, publisher);
};

/** 부른 사람의 커넥터들과 도전 토큰 */
export const myConnectors = async (config: KernelConfig): Promise<ReadonlyArray<StoreConnector & { readonly challenge: { readonly url: string; readonly token: string } }>> =>
{
    const publisher = await myPublisher(config);

    if (publisher === undefined)
    {
        return [];
    }

    const rows = await Promise.all((await config.store.listConnectors({ owner: { kind: "publisher", publisherId: publisher.id } })).map((connector) => storeRow(connector, config, publisher)));

    return rows.map((row) => ({ ...row, challenge: { url: challengeUrl(row.connector.url) ?? "", token: challengeToken(publisher.id, row.connector.url) } }));
};

export type ConnectorInstall =
    | { readonly ok: true; readonly appId: string }
    | { readonly ok: false; readonly reason: string; readonly status: 400 | 404 | 409 };

/**
 * 커넥터를 이 조직에 스킬 없는 앱으로 설치한다. 주소 틀이면 사람이 채운 값으로 설치 주소를 짓고, 커넥터로 지은 매니페스트를 동의와 함께 설치한다.
 *
 * ⚠ 같은 번호의 사설 앱이 있으면 덮지 않고 409 다. 사람이 먼저 지워야 한다(다른 서버의 앱을 모르고 바꾸지 않게 한다).
 */
export const installConnector = async (slug: string, input: { readonly values?: Readonly<Record<string, string>>; readonly granted?: ReadonlyArray<string> }, config: KernelConfig, now: Date = new Date()): Promise<ConnectorInstall> =>
{
    const row = await storeConnector(slug, config);

    if (row === undefined)
    {
        return { ok: false, reason: "커넥터를 찾지 못했어요.", status: 404 };
    }

    const filled = fillUrl(row.connector, input.values ?? {});

    if (!filled.ok)
    {
        return { ok: false, reason: filled.reason === "missing" ? `${row.connector.variables?.find((variable) => variable.name === filled.variable)?.label ?? filled.variable ?? "칸"}을 채워 주세요.` : "채운 값으로 주소를 지을 수 없어요.", status: 400 };
    }

    const existing = await config.store.getAppInstallation(config.tenantId, row.connector.slug);

    if (existing !== undefined && (existing.source?.kind !== "connector" || existing.source.connectorId !== row.connector.id))
    {
        return { ok: false, reason: `이미 같은 번호(${row.connector.slug})의 앱이 설치되어 있어요. 그 앱을 지운 뒤 설치해 주세요.`, status: 409 };
    }

    const manifest = connectorManifest(row.connector, filled.url, row.scan);
    const values = Object.fromEntries(Object.entries(input.values ?? {}).filter(([, value]) => value.trim() !== ""));
    const installed = await installWithConsent(manifest, input.granted ?? manifest.permissions, config, now, { kind: "connector", connectorId: row.connector.id, ...(Object.keys(values).length === 0 ? {} : { values }) });

    return installed.ok ? { ok: true, appId: manifest.id } : { ok: false, reason: installed.reason, status: 400 };
};

export type KeyResult = { readonly ok: true } | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 503 };

/**
 * 설치한 앱에 API 키를 넣는다. 금고에 `token` 종류로 봉인하고, 자원은 지금 서버 주소다(주소가 바뀌면 키를 보내지 않는다).
 *
 * ⚠ 키는 화면에 다시 보이지 않는다. 바꾸려면 새 키를 넣고, 지우려면 「연결 끊기」를 누른다.
 * ⚠ 키도 OAuth 연결처럼 주인(`holder`) 하나의 줄이다. 비우면 조직 공개 줄이고, 그 주인의 연결을 맺을 수 있는 사람만 넣는다(`canConnectHolder`).
 */
export const saveAppKey = async (appId: string, key: unknown, config: KernelConfig, now: Date = new Date(), holder: CredentialHolder = ORG_HOLDER): Promise<KeyResult> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return { ok: false, reason: "설치한 앱을 찾지 못했어요.", status: 404 };
    }

    const token = typeof key === "string" ? key.trim() : "";

    if (token === "" || token.length > 4096 || /\s/.test(token))
    {
        return { ok: false, reason: "키를 공백 없이 붙여 넣어 주세요.", status: 400 };
    }

    if (!validHolder(holder) || !canConnectHolder(config.principal, holder, await rosterOf(config)))
    {
        return { ok: false, reason: "이 연결에 키를 넣을 수 없어요.", status: 403 };
    }

    const vault = openVault(config);
    const resource = canonicalResource(app.server.url);

    if (!vault.ok || resource === undefined)
    {
        return { ok: false, reason: "연결 정보를 저장할 수 없어요.", status: 503 };
    }

    await ensureTenant(config);
    await config.store.saveAppCredential(config.tenantId, {
        appId,
        holder,
        kind: "token",
        status: "connected",
        resource,
        sealed: sealJson(vault.key, { token }, sealContext(config.tenantId, appId, "tokens", holder)),
        now: now.toISOString(),
    });

    return { ok: true };
};

/**
 * 운영 커넥터로 설치한 앱의 클라이언트 비밀. 미리 받은 번호로 연결할 때 토큰 교환에 싣는다(깃허브 · 허브스팟처럼 비밀이 드는 인가 서버).
 *
 * ⚠ 개발자의 커넥터와 사설 앱은 비밀을 쓰지 못한다. 매니페스트가 환경 변수의 이름을 고르게 두면 서버의 다른 비밀이 남의 인가 서버로 나간다.
 */
export const platformClientSecret = async (appId: string, config: KernelConfig, env: NodeJS.ProcessEnv = process.env): Promise<string | undefined> =>
{
    const installation = await config.store.getAppInstallation(config.tenantId, appId);

    if (installation?.source?.kind !== "connector")
    {
        return undefined;
    }

    const connector = await config.store.getConnector(installation.source.connectorId);
    const secret = connector?.owner.kind === "platform" ? env[platformSecretEnv(connector.slug)] : undefined;

    return secret === undefined || secret === "" ? undefined : secret;
};

/** 설치한 앱의 연결 방식. 커넥터로 설치했으면 그 커넥터의 인증에서, 사설 앱은 OAuth 하나다 */
export const appConnectMethods = async (appId: string, config: KernelConfig): Promise<ReadonlyArray<"oauth" | "api_key">> =>
{
    const installation = await config.store.getAppInstallation(config.tenantId, appId);
    const connector = installation?.source?.kind === "connector" ? await config.store.getConnector(installation.source.connectorId) : undefined;

    return connector === undefined ? ["oauth"] : connectMethods(connector.auth);
};
