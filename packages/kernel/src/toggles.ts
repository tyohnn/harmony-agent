import { ORG_HOLDER, connectionView, personHolder, type AppManifest } from "@os-playground/apps";
import { currentVersionOf, narrowSkills, TOGGLE_ID_LIMIT, toggleSeatKey, turnedOffOf, validSkillName, type SessionRecord, type ToggleItem, type ToggleKind, type TurnedOff } from "@os-playground/agents";

import { appConnection } from "./app-auth/connect";
import { installedVersionId } from "./app-skills";
import { listApps } from "./apps";
import { orgSkillPlugin, type SeatLoad } from "./attach-seat";
import { personOf, type KernelConfig } from "./config";
import { harmonyOf } from "./harmony";
import type { DefinitionOptions } from "./instances";

/**
 * 자리마다의 켜기(2026-11-11, `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`). 지금은 DM 의 자리다.
 *
 * ⚠ **세 층이다.** 설치(조직 소유자) · 연결(누구의 계정으로, `app-auth/`) · 켜기(이 대화에서 쓰나, 이 파일). 정의가 적은 MCP 서버와 스킬은 켜기의 대상이 아니다.
 * ⚠ **DM 의 후보는 조직이 설치한 것 모두이고 기본은 켜짐이다.** 설치한 앱(커넥터 포함), 보관하지 않은 독립 스킬, 켜진 앱에 든 스킬이다. 배포에 붙였는지는
 *    DM 과 상관없다. 그 DM 을 연 사람이 (배포, 사람)마다 끈다(`toggleSeatKey` 의 `dm`). 그 DM 의 스레드와 깨운 차례도 같은 목록을 쓴다.
 * ⚠ 켜진 앱도 연결 · 조직의 도구 권한 · 스토어의 보일 도구 · 환경의 「앱 자격 증명」 줄을 그대로 지난다(`app-turn.ts` · `withSessionCredentials`).
 *    그 자리의 연결이 없는 지켜지는 앱은 싣지 않는다.
 * ⚠ 장부가 실패하면 끈 것이 없는 것으로 보고 차례를 돌린다. 끄기는 사람의 고름이고 판정의 문이 아니다.
 */
export interface ToggleRow
{
    readonly kind: ToggleKind;
    /** 앱 번호이거나 SDK 가 부르는 스킬의 이름(`<앱 번호>:<스킬 이름>` · `org:<이름>`) */
    readonly id: string;
    readonly name: string;
    readonly on: boolean;
    /** 지켜지는 앱인데 그 자리의 연결(DM 이면 그 사람의 줄 → 조직 공개 줄)이 없으면 `true`. 그런 앱은 차례에 실리지 못한다 */
    readonly needsConnect?: boolean;
}

export interface DmToggles
{
    /** 후보를 고른 배포 */
    readonly instanceId: string;
    readonly apps: ReadonlyArray<ToggleRow>;
    readonly skills: ReadonlyArray<ToggleRow>;
}

/** DM 의 차례에 싣는 것. 앱의 스킬은 `skillApps` 의 플러그인으로 싣고, 끈 것은 스킬 필터로 가린다 */
export interface DmLoad extends SeatLoad
{
    /** 스킬 플러그인을 지을 앱. 켜진 앱과, 정의가 스킬을 적은 앱(끈 앱이어도)이다 */
    readonly skillApps: ReadonlyArray<AppManifest>;
    readonly off: TurnedOff;
}

/** DM 이나 DM 스레드면 그 DM 을 연 사람. 아니면 `undefined` 다 */
export const dmOpenerOf = (record: Pick<SessionRecord, "header" | "openedBy"> | undefined): string | undefined =>
    record !== undefined && (record.header.dm === true || record.header.dmThread !== undefined) ? record.openedBy : undefined;

/** 그 사람이 그 배포와의 DM 에서 끈 것. 읽지 못하면 끈 것이 없다 */
export const turnedOffFor = async (userId: string, instanceId: string, config: KernelConfig): Promise<TurnedOff> =>
    turnedOffOf(await config.store.listTurnedOff(config.tenantId, toggleSeatKey({ kind: "dm", instanceId, userId })).catch((error: unknown) =>
    {
        console.error(`[kernel] 끈 커넥터 · 스킬을 읽지 못했어요(${userId})`, error);

        return [];
    }));

/** 그 사람이 DM 을 열 수 있는 배포. 주지 않으면 하모니다. 없거나 보관했으면 `undefined` 다 */
export const dmInstance = async (instanceId: string | undefined, config: KernelConfig): Promise<{ readonly id: string } | undefined> =>
{
    const instance = instanceId === undefined ? await harmonyOf(config) : await config.store.getInstance(config.tenantId, instanceId);

    return instance === undefined || instance.status === "archived" ? undefined : instance;
};

/** 그 세션의 차례에 걸 끈 목록. DM · DM 스레드면 그 DM 을 연 사람이 그 배포에서 끈 것이고, 아니면 `undefined`(DM 이 아니다)다 */
export const dmTurnedOff = async (sessionId: string, config: KernelConfig): Promise<TurnedOff | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const opener = dmOpenerOf(record);

    return opener === undefined || record?.instanceId === undefined ? undefined : turnedOffFor(opener, record.instanceId, config);
};

/** 끈 앱을 뺀다. 설치한 앱만 들어오므로 설치를 지운 앱은 끈 줄이 남아 있어도 서지 않는다 */
export const withoutOffApps = <T extends { readonly id: string }>(apps: ReadonlyArray<T>, off: TurnedOff): ReadonlyArray<T> => apps.filter((app) => !off.apps.has(app.id));

/** 정의의 스킬이 가리키는 앱 번호(`custom` 의 `<앱 번호>:<스킬 이름>`) */
const definitionSkillApps = (skills: ReadonlyArray<{ readonly type: string; readonly skill_id: string }>): ReadonlySet<string> =>
    new Set(skills.flatMap((skill) => (skill.type === "custom" && skill.skill_id.includes(":") ? [skill.skill_id.split(":")[0] ?? ""] : [])));

interface SkillName
{
    /** SDK 가 부르는 이름 */
    readonly id: string;
    readonly name: string;
    /** 독립 스킬이면 장부의 스킬 번호 */
    readonly skillId?: string;
}

/** 조직의 독립 스킬(`org:<이름>`). 보관하지 않았고 승인한 지금 판이 있는 것만이다(`attach-seat.ts` 의 `orgSkillPlugin` 과 같은 거름) */
const orgSkillNames = async (config: KernelConfig): Promise<ReadonlyArray<SkillName>> =>
    (await Promise.all((await config.store.listSkills(config.tenantId)).map(async (skill) =>
    {
        if (skill.archived || !validSkillName(skill.name))
        {
            return [];
        }

        return currentVersionOf(await config.store.listSkillVersions(config.tenantId, skill.id)) === undefined ? [] : [{ id: `org:${skill.name}`, name: skill.name, skillId: skill.id }];
    }))).flat();

/** 설치한 앱들의 스킬 이름(`<앱 번호>:<스킬 이름>`). 설치한 판의 묶음에서 읽고 플러그인 폴더는 짓지 않는다 */
const appSkillNames = async (apps: ReadonlyArray<AppManifest>, config: KernelConfig): Promise<ReadonlyArray<SkillName>> =>
    (await Promise.all(apps.map(async (app) =>
    {
        const versionId = installedVersionId((await config.store.getAppInstallation(config.tenantId, app.id))?.source);
        const version = versionId === undefined ? undefined : await config.store.getVersion(versionId);

        return (version?.read.skills ?? []).map((skill): SkillName => ({ id: `${version?.read.appId ?? app.id}:${skill.name}`, name: skill.name }));
    }))).flat();

/**
 * 그 DM 의 차례에 싣는 것: 설치한 앱 가운데 끄지 않은 것, 독립 스킬 가운데 끄지 않은 것. 앱의 스킬은 켜진 앱과 정의가 스킬을 적은 앱의 플러그인으로 싣고,
 * 끈 것은 스킬 필터로 가린다(`withoutOffSkills`).
 */
export const dmLoad = async (installed: ReadonlyArray<AppManifest>, off: TurnedOff, definitionSkills: ReadonlyArray<{ readonly type: string; readonly skill_id: string }>, config: KernelConfig): Promise<DmLoad> =>
{
    const apps = withoutOffApps(installed, off);
    const named = definitionSkillApps(definitionSkills);
    const orgIds = (await orgSkillNames(config)).filter((skill) => !off.skills.has(skill.id)).flatMap((skill) => (skill.skillId === undefined ? [] : [skill.skillId]));

    return {
        apps,
        skillApps: installed.filter((app) => !off.apps.has(app.id) || named.has(app.id)),
        skills: await orgSkillPlugin(orgIds, config),
        off,
    };
};

/**
 * 끈 스킬을 뺀 정의의 SDK 선택. `loaded` 는 그 차례에 플러그인으로 실린 스킬의 이름이다. 끈 목록이 없으면(DM 이 아니다) 그대로다.
 *
 * ⚠ 정의가 스킬 필터를 적었으면 그대로 둔다(정의는 켜기의 대상이 아니다). 필터가 없으면 끈 스킬과 꺼진 앱의 스킬을 뺀 필터를 둔다(`narrowSkills`).
 * ⚠ 플러그인 폴더는 그대로 두고 필터로 가린다. 필터는 모델에게서 가리기만 하므로 파일은 셸로 읽을 수 있다(`instances.ts` 의 `definitionOptions` 와 같다).
 */
export const withoutOffSkills = (definition: DefinitionOptions, loaded: ReadonlyArray<string>, off: TurnedOff | undefined): DefinitionOptions =>
{
    if (off === undefined)
    {
        return definition;
    }

    const hidden = new Set([...off.skills, ...loaded.filter((name) => off.apps.has(name.split(":")[0] ?? ""))]);
    const { skills: _filter, ...rest } = definition;
    const narrowed = narrowSkills(definition.skills, loaded, hidden);

    return narrowed === undefined ? rest : { ...rest, skills: narrowed };
};

/** 앱 하나가 그 사람의 DM 에서 연결이 필요한지. 그 사람의 줄 → 조직 공개 줄 차례로 보고, 둘 다 없을 때만 지켜지는 서버인지 두드린다 */
const needsConnect = async (app: AppManifest, userId: string, config: KernelConfig): Promise<boolean> =>
{
    const mine = await appConnection(app, personHolder(userId), config);

    if (mine.state === "connected")
    {
        return false;
    }

    const org = await config.store.getAppCredential(config.tenantId, app.id, ORG_HOLDER);

    return connectionView(org, app.server.url).state !== "connected" && mine.protected;
};

const byName = (left: ToggleRow, right: ToggleRow): number => left.name.localeCompare(right.name, "ko") || left.id.localeCompare(right.id);

/**
 * 「+」 메뉴의 후보와 켜짐. `instanceId` 를 주지 않으면 하모니와의 DM 이다. 사람이 아니거나 DM 을 열 수 없는 배포면 `undefined` 다.
 *
 * ⚠ 스킬은 켜진 앱의 스킬과 조직의 독립 스킬이다. 꺼진 앱의 스킬은 차례에 실리지 않으므로 후보에도 서지 않는다.
 */
export const dmToggles = async (instanceId: string | undefined, config: KernelConfig): Promise<DmToggles | undefined> =>
{
    const person = personOf(config);
    const instance = person === undefined ? undefined : await dmInstance(instanceId, config);

    if (person === undefined || instance === undefined)
    {
        return undefined;
    }

    const [installed, off, orgSkills] = await Promise.all([listApps(config), turnedOffFor(person.userId, instance.id, config), orgSkillNames(config)]);
    const appRows = await Promise.all(installed.map(async (app): Promise<ToggleRow> =>
        ({ kind: "app", id: app.id, name: app.name, on: !off.apps.has(app.id), ...((await needsConnect(app, person.userId, config)) ? { needsConnect: true } : {}) })));
    const skills = [...await appSkillNames(withoutOffApps(installed, off), config), ...orgSkills];

    return {
        instanceId: instance.id,
        apps: [...appRows].sort(byName),
        skills: skills.map((skill): ToggleRow => ({ kind: "skill", id: skill.id, name: skill.name, on: !off.skills.has(skill.id) })).sort(byName),
    };
};

/**
 * 그 사람이 그 배포와의 DM 에서 하나를 켜거나 끈다. 사람이 아니거나, DM 을 열 수 없는 배포이거나, 이 조직에 설치하지 않은 앱 · 없는 스킬(설치한 앱의 스킬과
 * 보관하지 않은 독립 스킬 밖)이면 `missing` 이다.
 */
export const setDmToggle = async (instanceId: string, item: ToggleItem, on: boolean, config: KernelConfig, now: Date = new Date()): Promise<"saved" | "missing"> =>
{
    const person = personOf(config);
    const instance = person === undefined ? undefined : await dmInstance(instanceId, config);

    if (person === undefined || instance === undefined || item.id === "" || item.id.length > TOGGLE_ID_LIMIT)
    {
        return "missing";
    }

    const installed = await listApps(config);
    const known = item.kind === "app"
        ? installed.some((app) => app.id === item.id)
        : [...await appSkillNames(installed, config), ...await orgSkillNames(config)].some((skill) => skill.id === item.id);

    if (!known)
    {
        return "missing";
    }

    await config.store.setToggle(config.tenantId, toggleSeatKey({ kind: "dm", instanceId: instance.id, userId: person.userId }), item, on, now.toISOString());

    return "saved";
};
