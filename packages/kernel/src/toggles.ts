import { ORG_HOLDER, connectionView, personHolder, type AppManifest } from "@os-playground/apps";
import { currentVersionOf, loadedApps, loadedSkills, narrowSkills, TOGGLE_ID_LIMIT, toggleSeatKey, turnedOffOf, validSkillName, type SessionRecord, type ToggleItem, type ToggleKind, type TurnedOff } from "@os-playground/agents";

import { appConnection } from "./app-auth/connect";
import { installedVersionId } from "./app-skills";
import { listApps } from "./apps";
import { loadedForSeat } from "./attach";
import { personOf, type KernelConfig } from "./config";
import { harmonyOf } from "./harmony";
import type { DefinitionOptions } from "./instances";

/**
 * DM 의 「+」 메뉴에서 사람이 커넥터(앱)와 스킬을 켜고 끈다(2026-11-11,
 * `docs/decisions/2026-11-11-DM-의-커넥터와-스킬은-사람이-끈-것만-장부에-적고-그-사람의-DM-차례에서-뺀다.md`).
 *
 * ⚠ **좁히기만 한다.** 후보는 그 사람의 DM 차례가 지금 싣는 것 그대로다(그 배포에 붙은 앱과 그 앱의 스킬 · 독립 스킬, `attach-seat.ts`). 새로 싣는 것은 없다.
 * ⚠ **끈 목록은 그 DM 을 연 사람의 것이다.** DM 은 (배포, 사람) 하나의 대화라서 누가 말했든, 사람이 시작하지 않은 차례(깨운 차례)여도 같다(`dmTurnedOff`).
 *    채널의 차례는 읽지 않는다.
 * ⚠ 장부가 실패하면 끈 것이 없는 것으로 보고 차례를 돌린다. 끄기는 사람의 고름이고 판정의 문이 아니다.
 */
export interface ToggleRow
{
    readonly kind: ToggleKind;
    /** 앱 번호이거나 SDK 가 부르는 스킬의 이름(`<앱 번호>:<스킬 이름>` · `org:<이름>`) */
    readonly id: string;
    readonly name: string;
    readonly on: boolean;
    /** 지켜지는 앱인데 그 사람의 줄도 조직 공개 줄도 연결되지 않았으면 `true`. DM 의 차례는 그런 앱을 싣지 못한다 */
    readonly needsConnect?: boolean;
}

export interface DmToggles
{
    /** 후보를 고른 배포 */
    readonly instanceId: string;
    readonly apps: ReadonlyArray<ToggleRow>;
    readonly skills: ReadonlyArray<ToggleRow>;
}

/** DM 이나 DM 스레드면 그 DM 을 연 사람. 아니면 `undefined` 다 */
export const dmOpenerOf = (record: Pick<SessionRecord, "header" | "openedBy"> | undefined): string | undefined =>
    record !== undefined && (record.header.dm === true || record.header.dmThread !== undefined) ? record.openedBy : undefined;

const NOTHING_OFF: TurnedOff = { apps: new Set(), skills: new Set() };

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

/** 그 세션의 차례에 걸 끈 목록. DM · DM 스레드면 그 DM 을 연 사람의 것이고, 아니면 `undefined`(좁히지 않는다)다 */
export const dmTurnedOff = async (sessionId: string, config: KernelConfig): Promise<TurnedOff | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const opener = dmOpenerOf(record);

    return opener === undefined || record?.instanceId === undefined ? undefined : turnedOffFor(opener, record.instanceId, config);
};

/** 끈 앱을 뺀다. 끈 목록이 없으면 그대로다 */
export const withoutOffApps = <T extends { readonly id: string }>(apps: ReadonlyArray<T>, off: TurnedOff | undefined): ReadonlyArray<T> =>
    off === undefined ? apps : apps.filter((app) => !off.apps.has(app.id));

/**
 * 끈 스킬을 뺀 정의의 SDK 선택. `loaded` 는 그 차례에 플러그인으로 실린 스킬의 이름이다. 끈 목록이 없거나 실린 스킬 가운데 끈 것이 없으면 그대로다.
 *
 * ⚠ 플러그인 폴더는 그대로 두고 필터로 가린다. 필터는 모델에게서 가리기만 하므로 파일은 셸로 읽을 수 있다(`instances.ts` 의 `definitionOptions` 와 같다).
 */
export const withoutOffSkills = (definition: DefinitionOptions, loaded: ReadonlyArray<string>, off: TurnedOff | undefined): DefinitionOptions =>
{
    if (off === undefined)
    {
        return definition;
    }

    const { skills: _filter, ...rest } = definition;
    const narrowed = narrowSkills(definition.skills, loaded, off.skills);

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

/** 설치한 앱들의 스킬 이름(`<앱 번호>:<스킬 이름>`). 설치한 판의 묶음에서 읽고 플러그인 폴더는 짓지 않는다 */
const appSkillNames = async (apps: ReadonlyArray<AppManifest>, config: KernelConfig): Promise<ReadonlyArray<{ readonly id: string; readonly name: string }>> =>
    (await Promise.all(apps.map(async (app) =>
    {
        const versionId = installedVersionId((await config.store.getAppInstallation(config.tenantId, app.id))?.source);
        const version = versionId === undefined ? undefined : await config.store.getVersion(versionId);

        return (version?.read.skills ?? []).map((skill) => ({ id: `${version?.read.appId ?? app.id}:${skill.name}`, name: skill.name }));
    }))).flat();

/** 독립 스킬의 이름(`org:<이름>`). 보관하지 않았고 승인한 지금 판이 있는 것만이다(`attach-seat.ts` 의 `orgSkillPlugin` 과 같은 거름) */
const orgSkillNames = async (skillIds: ReadonlyArray<string>, config: KernelConfig): Promise<ReadonlyArray<{ readonly id: string; readonly name: string }>> =>
    (await Promise.all(skillIds.map(async (skillId) =>
    {
        const skill = await config.store.getSkill(config.tenantId, skillId);

        if (skill === undefined || skill.archived || !validSkillName(skill.name))
        {
            return [];
        }

        return currentVersionOf(await config.store.listSkillVersions(config.tenantId, skillId)) === undefined ? [] : [{ id: `org:${skill.name}`, name: skill.name }];
    }))).flat();

const byName = (left: ToggleRow, right: ToggleRow): number => left.name.localeCompare(right.name, "ko") || left.id.localeCompare(right.id);

/**
 * 「+」 메뉴의 후보와 켜짐. `instanceId` 를 주지 않으면 하모니와의 DM 이다. 사람이 아니거나 없는 배포 · 보관한 배포면 `undefined` 다.
 *
 * ⚠ 스킬은 켠 앱의 스킬과 그 배포에 붙은 독립 스킬이다. 끈 앱의 스킬은 차례에 실리지 않으므로 후보에도 서지 않는다.
 */
export const dmToggles = async (instanceId: string | undefined, config: KernelConfig): Promise<DmToggles | undefined> =>
{
    const person = personOf(config);
    const instance = person === undefined ? undefined : await dmInstance(instanceId, config);

    if (person === undefined || instance === undefined)
    {
        return undefined;
    }

    const [loaded, installed, off] = await Promise.all([loadedForSeat({ instanceId: instance.id }, config), listApps(config), turnedOffFor(person.userId, instance.id, config)]);
    const attached = new Set(loadedApps(loaded));
    const apps = installed.filter((app) => attached.has(app.id));
    const appRows = await Promise.all(apps.map(async (app): Promise<ToggleRow> =>
        ({ kind: "app", id: app.id, name: app.name, on: !off.apps.has(app.id), ...((await needsConnect(app, person.userId, config)) ? { needsConnect: true } : {}) })));
    const skills = [...await appSkillNames(withoutOffApps(apps, off), config), ...await orgSkillNames(loadedSkills(loaded), config)];

    return {
        instanceId: instance.id,
        apps: [...appRows].sort(byName),
        skills: skills.map((skill): ToggleRow => ({ kind: "skill", id: skill.id, name: skill.name, on: !off.skills.has(skill.id) })).sort(byName),
    };
};

/**
 * 그 사람의 것 하나를 켜거나 끈다. 이 조직에 설치하지 않은 앱 · 없는 스킬(설치한 앱의 스킬과 보관하지 않은 독립 스킬 밖)이면 `missing` 이다.
 * 사람이 아니면 `missing` 이다.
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
        : [...await appSkillNames(installed, config), ...await orgSkillNames((await config.store.listSkills(config.tenantId)).map((skill) => skill.id), config)].some((skill) => skill.id === item.id);

    if (!known)
    {
        return "missing";
    }

    await config.store.setToggle(config.tenantId, toggleSeatKey({ kind: "dm", instanceId: instance.id, userId: person.userId }), item, on, now.toISOString());

    return "saved";
};
