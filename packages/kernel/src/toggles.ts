import { type AppManifest } from "@os-playground/apps";
import {
    canEditPurpose,
    canSeeChannel,
    NOBODY,
    runnerOf,
    currentVersionOf,
    narrowSkills,
    orgAppOf,
    TOGGLE_ID_LIMIT,
    toggleSeatKey,
    validSkillName,
    type ChannelScope,
    type OrgApp,
    type ToggleItem,
    type ToggleKind,
    type ToggleSeat,
    type TurnedOff,
} from "@os-playground/agents";

import { rosterOf } from "./access";
import { appConnection } from "./app-auth/connect";
import { callHolder } from "./app-auth/credentials";
import { installedVersionId } from "./app-skills";
import { listApps } from "./apps";
import { personOf, type KernelConfig } from "./config";
import { harmonyOf } from "./harmony";
import type { DefinitionOptions } from "./instances";
import { turnedOffAt } from "./seat-load";
import { myInstallation, myInstallations } from "./installations";
import { channelRefusal } from "./project-control";

/**
 * 자리마다의 켜기(2026-11-11, `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`). 메뉴의 후보와 켜고 끄기다.
 * 턴이 무엇을 싣는지는 `seat-load.ts` 가 정한다.
 *
 * ⚠ **세 층이다.** 설치(조직 소유자) · 연결(누구의 계정으로, `app-auth/`) · 켜기(이 세션에서 쓰나, 이 파일). 정의가 적은 MCP 서버와 스킬은 켜기의 대상이 아니다.
 * ⚠ **후보는 조직이 설치한 것 모두이고 기본은 켜짐이다.** 설치한 앱(커넥터 · 보관하지 않은 조직 앱 포함)과 켜진 앱에 든 스킬이다(2026-11-16).
 * ⚠ **누가 바꾸나.** DM 은 그 DM 을 연 사람이 (배포, 사람)마다 바꾼다. 채널은 채널 하나에 설정 하나이고 채널의 목적을 고칠 수 있는 사람(`canEditPurpose`)이 바꾼다.
 *    사람마다의 채널 설정은 두지 않는다. 같은 스레드를 여러 사람이 이어 쓰기 때문이다.
 * ⚠ **후보와 연결은 그 자리의 실행 주체의 것이다**(2026-11-18, `seatConfig`). DM 은 그 DM 을 연 사람, 프로젝트 채널은 프로젝트를 만든 사람, 팀 채널은
 *    호출한 사람(그 사람이 말을 보내면 실행 주체가 된다)이다. 연결이 필요한지는 그 사람의 줄 하나로 본다.
 */
export interface ToggleRow
{
    readonly kind: ToggleKind;
    /** 앱 번호이거나 SDK 가 호출하는 스킬의 이름(`<앱 번호>:<스킬 이름>`, 조직 앱의 스킬도 같다) */
    readonly id: string;
    readonly name: string;
    /** 스킬이 든 앱의 번호. 메뉴가 앱 아래에 스킬을 펼친다(2026-11-16). 앱의 줄에는 없다 */
    readonly appId?: string;
    readonly on: boolean;
    /** 지켜지는 앱인데 그 자리의 연결이 없으면 `true`. 그런 앱은 턴에 실리지 못한다 */
    readonly needsConnect?: boolean;
}

export interface SeatToggles
{
    readonly apps: ReadonlyArray<ToggleRow>;
    readonly skills: ReadonlyArray<ToggleRow>;
}

export interface DmToggles extends SeatToggles
{
    /** 후보를 선택한 배포 */
    readonly instanceId: string;
}

export interface ChannelToggles extends SeatToggles
{
    /** 호출한 사람이 바꿀 수 있는지(채널의 목적을 고칠 수 있는 사람) */
    readonly editable: boolean;
}

/**
 * 끈 스킬을 뺀 정의의 SDK 선택. `loaded` 는 그 턴에 플러그인으로 실린 스킬의 이름이다. 끈 목록이 없으면(자리가 없는 세션) 그대로다.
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

interface SkillName
{
    /** SDK 가 호출하는 이름 */
    readonly id: string;
    readonly name: string;
    readonly appId: string;
}

/** 보관하지 않은 조직 앱(2026-11-16). 커넥터를 이은 조직 앱은 `listApps` 에도 선다 */
const liveOrgApps = async (config: KernelConfig): Promise<ReadonlyArray<OrgApp>> =>
    (await myInstallations(config)).flatMap((row) =>
    {
        const app = orgAppOf(row);

        return app === undefined || app.archived ? [] : [app];
    });

/** 조직 앱의 스킬(`<앱 번호>:<이름>`). 보관하지 않았고 승인한 지금 버전이 있는 것만이다(`seat-load.ts` 의 `orgSkillPlugin` 과 같은 거름) */
const orgSkillNames = async (config: KernelConfig): Promise<ReadonlyArray<SkillName>> =>
    (await Promise.all((await config.store.listSkills(config.tenantId)).map(async (skill) =>
    {
        if (skill.archived || !validSkillName(skill.name))
        {
            return [];
        }

        return currentVersionOf(await config.store.listSkillVersions(config.tenantId, skill.id)) === undefined ? [] : [{ id: `${skill.appId}:${skill.name}`, name: skill.name, appId: skill.appId }];
    }))).flat();

/** 설치한 앱들의 스킬 이름(`<앱 번호>:<스킬 이름>`). 설치한 버전의 묶음에서 읽고 플러그인 폴더는 짓지 않는다 */
const appSkillNames = async (apps: ReadonlyArray<AppManifest>, config: KernelConfig): Promise<ReadonlyArray<SkillName>> =>
    (await Promise.all(apps.map(async (app) =>
    {
        const versionId = installedVersionId((await myInstallation(app.id, config))?.source);
        const version = versionId === undefined ? undefined : await config.store.getVersion(versionId);

        return (version?.read.skills ?? []).map((skill): SkillName => ({ id: `${version?.read.appId ?? app.id}:${skill.name}`, name: skill.name, appId: app.id }));
    }))).flat();

/** 앱 하나가 그 자리에서 연결이 필요한지. 실행 주체의 줄이 연결되지 않았고 지켜지는 서버일 때다. 실행 주체가 없으면 연결할 사람이 없어 묻지 않는다 */
const needsConnect = async (app: AppManifest, config: KernelConfig): Promise<boolean> =>
{
    const holder = callHolder(config);
    const mine = holder === undefined ? undefined : await appConnection(app, holder, config);

    return mine !== undefined && mine.state !== "connected" && mine.protected;
};

/**
 * 그 자리의 실행 주체를 실은 설정. DM 은 그 DM 을 연 사람이고, 채널은 도메인의 `runnerOf` 에 프로젝트와 호출한 사람을 넘긴다(프로젝트 채널은 만든 사람,
 * 팀 채널은 호출한 사람).
 */
const seatConfig = async (seat: ToggleSeat, config: KernelConfig): Promise<KernelConfig> =>
{
    if (seat.kind === "dm")
    {
        return { ...config, runner: { kind: "person", userId: seat.userId } };
    }

    if (seat.kind === "project")
    {
        const project = await config.store.getProject(config.tenantId, seat.projectId);

        // ⚠ 없는 프로젝트의 자리는 아무도 아니다. 앱을 싣지 않는다
        return { ...config, runner: project === undefined ? NOBODY : runnerOf({ project: { createdBy: project.createdBy } }) };
    }

    const starter = personOf(config)?.userId;

    return { ...config, runner: runnerOf(starter === undefined ? {} : { starter }) };
};

const byName = (left: ToggleRow, right: ToggleRow): number => left.name.localeCompare(right.name, "ko") || left.id.localeCompare(right.id);

/**
 * 그 자리의 후보와 켜짐. 앱은 설치한 앱과 커넥터 없는 조직 앱이고, 스킬은 켜진 앱의 스킬이다(조직 앱의 스킬도 같다).
 * 꺼진 앱의 스킬은 턴에 실리지 않으므로 후보에도 서지 않는다
 */
const seatToggles = async (seat: ToggleSeat, outer: KernelConfig): Promise<SeatToggles> =>
{
    const config = await seatConfig(seat, outer);
    const [installed, off, orgApps, orgSkills] = await Promise.all([listApps(config), turnedOffAt(seat, config), liveOrgApps(config), orgSkillNames(config)]);
    const served = new Set(installed.map((app) => app.id));
    const appRows = await Promise.all(installed.map(async (app): Promise<ToggleRow> =>
        ({ kind: "app", id: app.id, name: app.name, on: !off.apps.has(app.id), ...((await needsConnect(app, config)) ? { needsConnect: true } : {}) })));
    const bareRows = orgApps.filter((app) => !served.has(app.id)).map((app): ToggleRow => ({ kind: "app", id: app.id, name: app.name, on: !off.apps.has(app.id) }));
    const live = new Set(orgApps.map((app) => app.id));
    const skills = [
        ...await appSkillNames(installed.filter((app) => !off.apps.has(app.id) && !live.has(app.id)), config),
        ...orgSkills.filter((skill) => live.has(skill.appId) && !off.apps.has(skill.appId)),
    ];

    return {
        apps: [...appRows, ...bareRows].sort(byName),
        skills: skills.map((skill): ToggleRow => ({ kind: "skill", id: skill.id, name: skill.name, appId: skill.appId, on: !off.skills.has(skill.id) })).sort(byName),
    };
};

/** 그 자리의 실행 주체가 추가한 앱(보관하지 않은 조직 앱 포함) · 있는 스킬(그 앱의 스킬과 조직 앱의 스킬)인지 */
const knownItem = async (item: ToggleItem, seat: ToggleSeat, outer: KernelConfig): Promise<boolean> =>
{
    const config = await seatConfig(seat, outer);

    if (item.id === "" || item.id.length > TOGGLE_ID_LIMIT)
    {
        return false;
    }

    const installed = await listApps(config);

    return item.kind === "app"
        ? installed.some((app) => app.id === item.id) || (await liveOrgApps(config)).some((app) => app.id === item.id)
        : [...await appSkillNames(installed, config), ...await orgSkillNames(config)].some((skill) => skill.id === item.id);
};

/** 그 사람이 DM 을 열 수 있는 배포. 주지 않으면 하모니다. 없거나 보관했으면 `undefined` 다 */
export const dmInstance = async (instanceId: string | undefined, config: KernelConfig): Promise<{ readonly id: string } | undefined> =>
{
    const instance = instanceId === undefined ? await harmonyOf(config) : await config.store.getInstance(config.tenantId, instanceId);

    return instance === undefined || instance.status === "archived" ? undefined : instance;
};

/** 그 사람이 그 배포와의 DM 에서 끈 것. `@` 후보가 쓴다 */
export const dmTurnedOff = (userId: string, instanceId: string, config: KernelConfig): Promise<TurnedOff> => turnedOffAt({ kind: "dm", instanceId, userId }, config);

/** DM 의 「+」 메뉴의 후보와 켜짐. `instanceId` 를 주지 않으면 하모니와의 DM 이다. 사람이 아니거나 DM 을 열 수 없는 배포면 `undefined` 다 */
export const dmToggles = async (instanceId: string | undefined, config: KernelConfig): Promise<DmToggles | undefined> =>
{
    const person = personOf(config);
    const instance = person === undefined ? undefined : await dmInstance(instanceId, config);

    if (person === undefined || instance === undefined)
    {
        return undefined;
    }

    return { instanceId: instance.id, ...await seatToggles({ kind: "dm", instanceId: instance.id, userId: person.userId }, config) };
};

/** 그 사람이 그 배포와의 DM 에서 하나를 켜거나 끈다. 사람이 아니거나, DM 을 열 수 없는 배포이거나, 설치하지 않은 앱 · 없는 스킬이면 `missing` 이다 */
export const setDmToggle = async (instanceId: string, item: ToggleItem, on: boolean, config: KernelConfig, now: Date = new Date()): Promise<"saved" | "missing"> =>
{
    const person = personOf(config);
    const instance = person === undefined ? undefined : await dmInstance(instanceId, config);

    const seat: ToggleSeat | undefined = person === undefined || instance === undefined ? undefined : { kind: "dm", instanceId: instance.id, userId: person.userId };

    if (seat === undefined || !(await knownItem(item, seat, config)))
    {
        return "missing";
    }

    await config.store.setToggle(config.tenantId, toggleSeatKey(seat), item, on, now.toISOString());

    return "saved";
};

/** 채널의 켜기 설정과 호출한 사람이 바꿀 수 있는지. 볼 수 없는 채널이면 `undefined` 다 */
export const channelToggles = async (scope: ChannelScope, config: KernelConfig): Promise<ChannelToggles | undefined> =>
{
    const roster = await rosterOf(config);

    if (!canSeeChannel(config.principal, scope, roster))
    {
        return undefined;
    }

    return { editable: canEditPurpose(config.principal, scope, roster), ...await seatToggles(scope, config) };
};

/**
 * 채널에서 하나를 켜거나 끈다. 볼 수 없는 채널 · 설치하지 않은 앱 · 없는 스킬이면 `missing`, 채널의 목적을 고칠 수 없는 사람이면 `not-member`
 * (다른 사람이 만든 프로젝트면 `view-only`, 2026-11-18)다.
 */
export const setChannelToggle = async (scope: ChannelScope, item: ToggleItem, on: boolean, config: KernelConfig, now: Date = new Date()): Promise<"saved" | "missing" | "not-member" | "view-only"> =>
{
    const roster = await rosterOf(config);

    if (!canSeeChannel(config.principal, scope, roster) || !(await knownItem(item, scope, config)))
    {
        return "missing";
    }

    if (!canEditPurpose(config.principal, scope, roster))
    {
        return channelRefusal(scope);
    }

    await config.store.setToggle(config.tenantId, toggleSeatKey(scope), item, on, now.toISOString());

    return "saved";
};
