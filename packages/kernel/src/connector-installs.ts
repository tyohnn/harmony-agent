import {
    canonicalResource,
    challengeUrl,
    connectionAppName,
    connectionsOf,
    connectorManifest,
    connectMethods,
    fillUrl,
    newConnectionId,
    ORG_HOLDER,
    ownsConnector,
    platformSecretEnv,
    readConnectionLabel,
    sealContext,
    validHolder,
    type Connection,
    type Connector,
    type CredentialHolder,
    type ConnectorScan,
    type Publisher,
} from "@os-playground/apps";
import { canConnectHolder } from "@os-playground/agents";

import { installWithConsent } from "./app-consent";
import { openVault, sealJson } from "./app-auth/credentials";
import { rosterOf } from "./access";
import { getApp } from "./apps";
import { ensureTenant, type KernelConfig } from "./config";
import { connectorConnectionView, type ConnectorConnectionView } from "./connector-auth";
import { challengeToken, ensureCatalog, myPublisher } from "./connectors";

/**
 * 커넥터를 조직에 설치하는 쪽(7c-1). 스토어의 커넥터 탭 · 커넥터를 스킬 없는 앱으로 설치 · API 키를 금고에 봉인 · 운영 커넥터의 클라이언트 비밀 ·
 * 설치한 앱의 연결 방식. 등록부(등록 · 스캔 · 도메인 확인)는 `connectors.ts` 다.
 *
 * ⚠ API 키는 금고에 `token` 종류로 봉인하고 커널 밖으로 내지 않는다. 화면 · 모델에 가는 것은 `Authorization` 값뿐이다(`bearerFor`).
 */
/** 스토어의 커넥터 한 줄. 이 조직에 설치했는지와, 호출한 사람의 커넥터인지 함께 담는다 */
export interface StoreConnector
{
    readonly connector: Connector;
    readonly scan?: ConnectorScan;
    readonly installed: boolean;
    /** 이 조직에 그 커넥터로 설치한 연결들. 설치한 턴이다 */
    readonly connections: ReadonlyArray<Connection>;
    readonly mine: boolean;
    readonly methods: ReadonlyArray<"oauth" | "api_key">;
}

const storeRow = async (connector: Connector, config: KernelConfig, publisher: Publisher | undefined): Promise<StoreConnector> =>
{
    const [scan, installations] = await Promise.all([config.store.latestConnectorScan(connector.id), config.store.listAppInstallations(config.tenantId)]);
    const connections = connectionsOf(installations, connector.id);

    return {
        connector,
        ...(scan === undefined ? {} : { scan }),
        installed: connections.length > 0,
        connections,
        mine: ownsConnector(connector, publisher?.id),
        methods: connectMethods(connector.auth),
    };
};

/**
 * 스토어의 커넥터 탭. 운영 카탈로그와 호출한 사람이 등록한 커넥터다. 다른 개발자의 커넥터는 패키지로 제출해 게시해야 스토어에 선다(7c-3 · 7c-4).
 */
export const storeConnectors = async (config: KernelConfig): Promise<ReadonlyArray<StoreConnector>> =>
{
    await ensureCatalog(config);

    const publisher = await myPublisher(config);
    const platform = await config.store.listConnectors({ owner: { kind: "platform" } });
    const mine = publisher === undefined ? [] : await config.store.listConnectors({ owner: { kind: "publisher", publisherId: publisher.id } });

    return Promise.all([...platform, ...mine].map((connector) => storeRow(connector, config, publisher)));
};

/** 커넥터 하나. 호출한 사람이 볼 수 없는(남의 개발자) 커넥터는 없는 것으로 답한다 */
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

/** 호출한 사람의 커넥터들과 도전 토큰, 콘솔에서 맺은 OAuth 연결(B2) */
export const myConnectors = async (config: KernelConfig): Promise<ReadonlyArray<StoreConnector & { readonly challenge: { readonly url: string; readonly token: string }; readonly connection: ConnectorConnectionView }>> =>
{
    const publisher = await myPublisher(config);

    if (publisher === undefined)
    {
        return [];
    }

    const rows = await Promise.all((await config.store.listConnectors({ owner: { kind: "publisher", publisherId: publisher.id } })).map((connector) => storeRow(connector, config, publisher)));

    return Promise.all(rows.map(async (row) => ({
        ...row,
        challenge: { url: challengeUrl(row.connector.url, row.connector.challengeBase) ?? "", token: challengeToken(publisher.id, row.connector.url) },
        connection: await connectorConnectionView(row.connector, publisher.id, config),
    })));
};

export type ConnectorInstall =
    | { readonly ok: true; readonly appId: string }
    | { readonly ok: false; readonly reason: string; readonly status: 400 | 404 | 409 };

/** 설치할 때 받는 칸. `label` 을 주면 그 이름의 연결을 하나 더 세운다 */
export interface ConnectorInstallInput
{
    readonly values?: Readonly<Record<string, string>>;
    readonly granted?: ReadonlyArray<string>;
    readonly label?: unknown;
}

/**
 * 커넥터를 이 조직에 스킬 없는 앱으로 설치한다. 주소 프레임이면 사람이 채운 값으로 설치 주소를 짓고, 커넥터로 지은 매니페스트를 동의와 함께 설치한다.
 *
 * ⚠ 연결 이름(`label`)이 없으면 앱 번호는 슬러그이고, 그 커넥터의 첫 연결을 세우거나 고친다. 같은 번호의 다른 앱이 있으면 덮지 않고 409 다.
 *    사람이 먼저 삭제해야 한다(다른 서버의 앱을 모르고 바꾸지 않게 한다).
 * ⚠ 연결 이름이 있으면 연결을 하나 더 세운다(2026-11-06). 슬러그가 비어 있으면 슬러그를, 아니면 `<슬러그>-<무작위 4자>` 를 앱 번호로 쓴다
 *    (`newConnectionId`). 같은 커넥터에 같은 이름의 연결이 있으면 409 다. 앱 번호에는 뜻을 담지 않고, 이름은 앱 이름과 출처에만 둔다.
 */
export const installConnector = async (slug: string, input: ConnectorInstallInput, config: KernelConfig, now: Date = new Date(), draw?: () => string): Promise<ConnectorInstall> =>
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

    const target = await connectionTarget(row.connector, input.label, config, draw);

    if (!target.ok)
    {
        return target;
    }

    const manifest = { ...connectorManifest(row.connector, filled.url, row.scan), id: target.appId, name: connectionAppName(row.connector.name, target.label) };
    const values = Object.fromEntries(Object.entries(input.values ?? {}).filter(([, value]) => value.trim() !== ""));
    const source = { kind: "connector" as const, connectorId: row.connector.id, ...(Object.keys(values).length === 0 ? {} : { values }), ...(target.label === undefined ? {} : { label: target.label }) };
    const installed = await installWithConsent(manifest, input.granted ?? manifest.permissions, config, now, source);

    return installed.ok ? { ok: true, appId: manifest.id } : { ok: false, reason: installed.reason, status: 400 };
};

type Target = { readonly ok: true; readonly appId: string; readonly label?: string } | { readonly ok: false; readonly reason: string; readonly status: 400 | 409 };

/** 설치할 앱 번호와 연결 이름. 연결 이름이 없으면 슬러그의 첫 연결이다 */
const connectionTarget = async (connector: Connector, rawLabel: unknown, config: KernelConfig, draw?: () => string): Promise<Target> =>
{
    const installations = await config.store.listAppInstallations(config.tenantId);
    const taken = new Set(installations.map((row) => row.manifest.id));
    const atSlug = installations.find((row) => row.manifest.id === connector.slug);
    const fromConnector = atSlug?.source?.kind === "connector" && atSlug.source.connectorId === connector.id;

    if (rawLabel === undefined)
    {
        if (atSlug !== undefined && !fromConnector)
        {
            return { ok: false, reason: `이미 같은 번호(${connector.slug})의 앱이 설치되어 있어요. 그 앱을 삭제한 뒤 설치해 주세요.`, status: 409 };
        }

        const label = atSlug?.source?.kind === "connector" ? atSlug.source.label : undefined;

        return { ok: true, appId: connector.slug, ...(label === undefined ? {} : { label }) };
    }

    const read = readConnectionLabel(rawLabel);

    if (!read.ok)
    {
        return { ok: false, reason: read.reason, status: 400 };
    }

    if (connectionsOf(installations, connector.id).some((connection) => connection.label === read.label))
    {
        return { ok: false, reason: `「${read.label}」 연결이 이미 있어요. 다른 이름을 적어 주세요.`, status: 409 };
    }

    return { ok: true, appId: taken.has(connector.slug) ? newConnectionId(connector.slug, taken, draw) : connector.slug, label: read.label };
};

export type RenameResult = { readonly ok: true } | { readonly ok: false; readonly reason: string; readonly status: 400 | 404 };

/** 커넥터로 세운 연결의 이름을 고친다. 앱 이름과 출처의 이름이 바뀌고 앱 번호는 그대로다 */
export const renameConnection = async (appId: string, rawLabel: unknown, config: KernelConfig, now: Date = new Date()): Promise<RenameResult> =>
{
    const installation = await config.store.getAppInstallation(config.tenantId, appId);
    const source = installation?.source;
    const connector = source?.kind === "connector" ? await config.store.getConnector(source.connectorId) : undefined;

    if (installation === undefined || source?.kind !== "connector" || connector === undefined)
    {
        return { ok: false, reason: "커넥터로 설치한 앱을 찾지 못했어요.", status: 404 };
    }

    const read = readConnectionLabel(rawLabel);

    if (!read.ok)
    {
        return { ok: false, reason: read.reason, status: 400 };
    }

    await config.store.saveAppInstallation(config.tenantId, {
        manifest: { ...installation.manifest, name: connectionAppName(connector.name, read.label) },
        source: { ...source, label: read.label },
        now: now.toISOString(),
    });

    return { ok: true };
};

export type KeyResult = { readonly ok: true } | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 503 };

/**
 * 설치한 앱에 API 키를 넣는다. 금고에 `token` 종류로 봉인하고, 자원은 지금 서버 주소다(주소가 바뀌면 키를 보내지 않는다).
 *
 * ⚠ 키는 화면에 다시 보이지 않는다. 바꾸려면 새 키를 넣고, 삭제하려면 「연결 끊기」를 누른다.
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
 * 운영 커넥터로 설치한 앱의 클라이언트 비밀. 미리 받은 번호로 연결할 때 토큰 교환에 담는다(깃허브 · 허브스팟처럼 비밀이 드는 인가 서버).
 *
 * ⚠ 개발자의 커넥터와 사설 앱은 비밀을 쓰지 못한다. 매니페스트가 환경 변수의 이름을 선택하게 두면 서버의 다른 비밀이 남의 인가 서버로 나간다.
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
