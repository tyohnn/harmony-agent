import { chosenPermissions, connectorManifest, decodeManifest, fillUrl, type AppInstallation } from "@os-playground/apps";
import { attachConnectorVerdict, canEditAppSkills, canManageSkill, ORG_APP_NAME_LIMIT, orgAppIdFor, orgAppName, orgAppOf, type OrgApp } from "@os-playground/agents";

import { rosterOf } from "./access";
import { forgetAppAccess } from "./app-events";
import { appOwnerOf, ensureTenant, personOf, type KernelConfig } from "./config";
import { myInstallations } from "./installations";
import { storeConnector } from "./connector-installs";
import { ensureCatalog } from "./connectors";

/**
 * 조직 앱(2026-11-16, `docs/decisions/2026-11-16-설치하는-단위는-앱-하나이고-조직이-만든-스킬은-조직-앱에-든다.md`). 만들기 · 보관 · 커넥터 잇기다.
 * 스킬을 더하는 일은 `org-skills.ts` 의 `createOrgSkill`(`into`)이 한다.
 *
 * ⚠ **조직 앱은 구성원 누구나 만든다.** 지난 독립 스킬을 누구나 만들던 것을 잇는다. 보관은 만든 사람과 조직 소유자만 한다(스킬의 `canManageSkill` 과 같다).
 * ⚠ **커넥터를 잇는 일은 조직 소유자만 하고 하나까지다**(`attachConnectorVerdict`). 이으면 같은 설치 줄의 매니페스트에 서버가 서고 출처는 `org` 그대로라,
 *    연결 · 금고 · 동의 · 도구 이름이 그 앱 번호를 쓰고 조직 앱의 스킬은 그대로 남는다. 동의는 조직의 것으로 함께 적는다.
 * ⚠ **조직 앱도 사람마다 추가한다**(2026-11-18). 등록 줄은 조직에 하나이고, 만든 사람의 목록에는 만들 때 함께 서며 다른 사람은 「추가」로 제 목록에 세운다
 *    (`addOrgApp`). 사람의 줄은 등록 줄을 가리키기만 해서 커넥터를 잇거나 보관하면 추가한 사람 모두에게 그대로 보인다(`installations.ts`).
 */
export type OrgAppOutcome<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 };

const refused = (reason: string, status: 400 | 403 | 404 | 409): { readonly ok: false; readonly reason: string; readonly status: 400 | 403 | 404 | 409 } => ({ ok: false, reason, status });

/** 그 조직의 조직 앱. 조직 앱이 아니면 `undefined` 다 */
export const orgAppIn = async (appId: string, config: KernelConfig): Promise<OrgApp | undefined> =>
{
    const row = await config.store.getOrgApp(config.tenantId, appId);

    return row === undefined ? undefined : orgAppOf(row);
};

/**
 * 조직 앱의 번호로 쓰지 않을 것: 그 조직의 설치 줄과 카탈로그 커넥터 · 스토어 앱의 슬러그.
 *
 * ⚠ 조직 앱은 지우지 못한다. 구성원이 슬러그와 같은 번호를 차지하면 소유자가 그 앱을 설치할 길이 없어 꼬리를 붙여 비킨다(보안 리뷰 2026-11-17).
 */
export const takenAppIds = async (config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<string>> =>
{
    await ensureCatalog(config, now);

    const [installed, connectors, listings] = await Promise.all([
        config.store.listOrgApps(config.tenantId),
        config.store.listConnectors(),
        config.store.listListings(),
    ]);

    return [...installed.map((row) => row.manifest.id), ...connectors.map((connector) => connector.slug), ...listings.map((listing) => listing.slug)];
};

/** 조직 앱을 만든다. 사람만 하고, 번호는 이름에서 짓는다(`orgAppIdFor`) */
export const createOrgApp = async (rawName: string, config: KernelConfig, now: Date = new Date()): Promise<OrgAppOutcome<OrgApp>> =>
{
    const person = personOf(config);
    const name = orgAppName(rawName);

    if (person === undefined)
    {
        return refused("앱은 사람만 만들 수 있어요.", 403);
    }

    if (name === undefined)
    {
        return refused(`앱 이름은 ${ORG_APP_NAME_LIMIT}자 안으로 적어 주세요. 줄바꿈과 꺾쇠는 쓸 수 없어요.`, 400);
    }

    await ensureTenant(config);

    const taken = await takenAppIds(config, now);
    const made = await config.store.createOrgApp(config.tenantId, { id: orgAppIdFor(name, crypto.randomUUID(), taken), name, createdBy: person.userId, createdAt: now.toISOString() });

    if (made === "id-taken")
    {
        return refused("같은 앱이 방금 생겼어요. 다시 만들어 주세요.", 409);
    }

    const app = made === undefined ? undefined : orgAppOf(made);

    if (app === undefined)
    {
        return refused("이 조직의 사람만 앱을 만들 수 있어요.", 403);
    }

    // ⚠ 만든 사람의 목록에는 함께 선다. 다른 사람은 「추가」로 세운다
    await addOrgApp(app.id, config, now);

    return { ok: true, value: app };
};

/**
 * 조직 앱을 실행 주체(호출한 사람)의 목록에 추가한다(2026-11-18). 보관한 앱은 추가하지 않고, 같은 번호의 다른 앱을 이미 추가했으면 거절한다.
 * 이미 추가했으면 그대로 둔다.
 */
export const addOrgApp = async (appId: string, config: KernelConfig, now: Date = new Date()): Promise<OrgAppOutcome<OrgApp>> =>
{
    const owner = appOwnerOf(config);
    const row = await config.store.getOrgApp(config.tenantId, appId);
    const app = row === undefined ? undefined : orgAppOf(row);

    if (owner === undefined)
    {
        return refused("앱은 사람만 추가할 수 있어요.", 403);
    }

    if (row === undefined || app === undefined || app.archived)
    {
        return refused("앱을 찾지 못했어요.", 404);
    }

    const mine = await config.store.getAppInstallation(config.tenantId, owner, appId);

    if (mine !== undefined && mine.source?.kind !== "org")
    {
        return refused(`이미 같은 앱이 있어요: ${mine.manifest.name}. 그 앱을 삭제한 뒤 추가해 주세요.`, 409);
    }

    if (mine === undefined)
    {
        const saved = await config.store.saveAppInstallation(config.tenantId, owner, {
            manifest: { id: app.id, name: app.name, permissions: [] },
            source: { kind: "org", createdBy: app.createdBy },
            now: now.toISOString(),
        });

        if (saved === undefined)
        {
            return refused("이 조직의 사람만 앱을 추가할 수 있어요.", 403);
        }
    }

    return { ok: true, value: app };
};

/** 조직 앱을 보관한다. 안의 스킬도 보관된다. 만든 사람과 조직 소유자만 한다 */
export const archiveOrgApp = async (appId: string, config: KernelConfig): Promise<OrgAppOutcome<OrgApp>> =>
{
    const app = await orgAppIn(appId, config);
    const person = personOf(config);

    if (app === undefined)
    {
        return refused("앱을 찾지 못했어요.", 404);
    }

    if (person === undefined || !canManageSkill(await rosterOf(config), { type: "user", userId: person.userId }, app))
    {
        return refused("앱을 만든 사람이나 조직 소유자만 보관할 수 있어요.", 403);
    }

    // ⚠ 커넥터를 이은 앱이면 보관하기 전에 그 연결 · 동의 · 구독을 걷는다. 보관한 앱은 MCP 의 길에 서지 않는다(`apps.ts` 의 `served`).
    //   커넥터는 소유자가 이은 것이라 그 앱의 보관도 소유자만 한다. 만든 구성원이 소유자의 연결을 걷지 못하게 한다(보안 리뷰 2026-11-17)
    if (!app.archived && decodeManifest((await config.store.getOrgApp(config.tenantId, appId))?.manifest).ok)
    {
        if (config.principal.kind !== "person" || config.principal.role !== "owner")
        {
            return refused("커넥터가 연결된 앱은 조직 소유자만 보관할 수 있어요.", 403);
        }

        await forgetAppAccess(appId, config);
    }

    const archived = await config.store.archiveOrgApp(config.tenantId, appId);
    const read = archived === undefined ? undefined : orgAppOf(archived);

    return read === undefined ? refused("앱을 찾지 못했어요.", 404) : { ok: true, value: read };
};

export interface AttachInput
{
    /** 이을 커넥터의 슬러그 */
    readonly connector: string;
    /** 커넥터 주소의 칸(수파베이스의 `project_ref` 등) */
    readonly values?: Readonly<Record<string, string>>;
    /** 동의할 권한. 주지 않으면 커넥터가 바라는 권한 모두다 */
    readonly granted?: ReadonlyArray<string>;
}

/** 조직 앱에 커넥터 하나를 잇는다. 조직 소유자만 하고, 이미 이었거나 보관한 앱이면 거절한다 */
export const attachAppConnector = async (appId: string, input: AttachInput, config: KernelConfig, now: Date = new Date()): Promise<OrgAppOutcome<OrgApp>> =>
{
    const row = await config.store.getOrgApp(config.tenantId, appId);
    const app = row === undefined ? undefined : orgAppOf(row);

    if (row === undefined || app === undefined || row.source?.kind !== "org")
    {
        return refused("앱을 찾지 못했어요.", 404);
    }

    const verdict = attachConnectorVerdict(app, row.source.connectorId !== undefined || row.manifest.server !== undefined, config.principal);

    if (verdict !== "ok")
    {
        return refused(
            verdict === "not-owner" ? "커넥터는 조직 소유자만 연결할 수 있어요." : verdict === "archived" ? "보관한 앱에는 커넥터를 연결할 수 없어요." : "이 앱에는 이미 커넥터가 있어요. 앱 하나에 커넥터는 하나까지예요.",
            verdict === "not-owner" ? 403 : 409,
        );
    }

    const found = await storeConnector(input.connector, config);

    if (found === undefined)
    {
        return refused("커넥터를 찾지 못했어요.", 404);
    }

    const filled = fillUrl(found.connector, input.values ?? {});

    if (!filled.ok)
    {
        return refused("커넥터 주소의 칸을 채워 주세요.", 400);
    }

    const decoded = decodeManifest({ ...connectorManifest(found.connector, filled.url, found.scan), id: app.id, name: app.name });
    const values = Object.fromEntries(Object.entries(input.values ?? {}).filter(([, value]) => value.trim() !== ""));

    if (!decoded.ok)
    {
        return refused(decoded.reason, 400);
    }

    await ensureTenant(config);

    const attached = await config.store.attachOrgAppServer(config.tenantId, appId, {
        manifest: decoded.manifest,
        connectorId: found.connector.id,
        ...(Object.keys(values).length === 0 ? {} : { values }),
        now: now.toISOString(),
    });

    if (attached === undefined)
    {
        return refused("보관한 앱에는 커넥터를 연결할 수 없어요.", 409);
    }

    // ⚠ 동의는 사람마다다(2026-11-18). 커넥터를 잇는 소유자가 켠 권한은 그 사람의 동의다. 다른 사람은 추가한 뒤 제 동의를 적는다
    const owner = personOf(config);

    if (owner !== undefined)
    {
        await config.store.saveAppGrant(config.tenantId, { userId: owner.userId, appId, permissions: chosenPermissions(decoded.manifest.permissions, input.granted ?? decoded.manifest.permissions), now: now.toISOString() });
    }

    const after = await orgAppIn(appId, config);

    return after === undefined ? refused("앱을 찾지 못했어요.", 404) : { ok: true, value: after };
};

/** 조직 앱 한 줄과 그것을 보는 사람이 할 수 있는 일. 화면의 목록과 앱 페이지가 읽는다 */
export interface OrgAppRow
{
    readonly app: OrgApp;
    /** 이은 커넥터의 번호. 잇지 않았으면 없다 */
    readonly connectorId?: string;
    /** 매니페스트에 서버가 섰는가(커넥터를 이었는가) */
    readonly connected: boolean;
    /** 보는 사람이 보관할 수 있는가(만든 사람과 조직 소유자) */
    readonly canArchive: boolean;
    /** 보는 사람이 커넥터를 이을 수 있는가(`attachConnectorVerdict`) */
    readonly canAttach: boolean;
    /** 보는 사람이 스킬을 더할 수 있는가(`canEditAppSkills`: 커넥터를 이은 앱은 소유자만) */
    readonly canAddSkills: boolean;
    /** 보는 사람이 제 목록에 추가했는가(2026-11-18) */
    readonly added: boolean;
}

const rowsOf = async (rows: ReadonlyArray<AppInstallation>, config: KernelConfig): Promise<ReadonlyArray<OrgAppRow>> =>
{
    const person = personOf(config);
    const roster = rows.length === 0 || person === undefined ? undefined : await rosterOf(config);
    const added = new Set((await myInstallations(config)).filter((row) => row.source?.kind === "org").map((row) => row.manifest.id));

    return rows.flatMap((row) =>
    {
        const app = orgAppOf(row);

        if (app === undefined || row.source?.kind !== "org")
        {
            return [];
        }

        const connected = row.manifest.server !== undefined;

        return [{
            app,
            ...(row.source.connectorId === undefined ? {} : { connectorId: row.source.connectorId }),
            connected,
            canArchive: !app.archived && person !== undefined && roster !== undefined && canManageSkill(roster, { type: "user", userId: person.userId }, app),
            canAttach: attachConnectorVerdict(app, row.source.connectorId !== undefined || connected, config.principal) === "ok",
            canAddSkills: canEditAppSkills({ kind: "org", app, connected }, config.principal),
            added: added.has(app.id),
        }];
    });
};

/**
 * 그 조직의 조직 앱. 서버가 없는 앱도 싣는다(`listApps` 는 서버가 선 앱만 싣는다). 보관한 앱은 `archived` 일 때만 싣는다.
 */
export const listOrgApps = async (config: KernelConfig, options: { readonly archived?: boolean } = {}): Promise<ReadonlyArray<OrgAppRow>> =>
{
    const rows = (await config.store.listOrgApps(config.tenantId)).filter((row) => row.source?.kind === "org" && (row.source.archived === true) === (options.archived === true));

    return rowsOf(rows, config);
};

/** 조직 앱 하나의 줄. 조직 앱이 아니면 `undefined` 다 */
export const orgAppRow = async (appId: string, config: KernelConfig): Promise<OrgAppRow | undefined> =>
{
    const row = await config.store.getOrgApp(config.tenantId, appId);

    return row === undefined ? undefined : (await rowsOf([row], config))[0];
};

/** 설치한 줄이 어디서 왔는가. 출처가 없으면 매니페스트를 붙여 넣은 앱이다 */
export type InstallKind = "org" | "connector" | "listing" | "version" | "upload" | "custom" | "pasted";

/** 내가 추가한 앱 번호마다의 출처. 화면의 한 목록이 줄마다 「조직 앱」 · 「커넥터」 · 「스토어 앱」을 가른다 */
export const installKinds = async (config: KernelConfig): Promise<Readonly<Record<string, InstallKind>>> =>
    Object.fromEntries((await myInstallations(config)).map((row) => [row.manifest.id, row.source?.kind ?? "pasted"]));
