import { createHash } from "node:crypto";
import { join } from "node:path";

import { appsToLoad, channelOfKey, currentVersionOf, legacySkillRename, toggleSeatKey, turnedOffOf, validSkillName, validSkillPath, type ChannelScope, type DroppedApp, type SkillVersion, type ToggleSeat, type TurnedOff } from "@os-playground/agents";
import { validAppId, type AppManifest } from "@os-playground/apps";

import { threadOfSession } from "./channel-context";
import { channelMarkOf } from "./channel-session";
import type { KernelConfig } from "./config";
import { myInstallations } from "./installations";
import { loggedAs } from "./failure";
import { ensurePlugin } from "./plugin-folder";
import { skillFileBytes, skillFilesOf } from "./skill-folders";

/**
 * 세션 턴이 싣는 앱과 독립 스킬(2026-11-11, `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`).
 *
 * ⚠ **배포의 세션은 정의에 적힌 앱 가운데 실행 주체가 추가한 것과 그 조직 앱의 스킬을 싣고, 그 세션이 선 자리(`ToggleSeat`)에서 끈 것만 뺀다**
 *    (2026-11-18, 도메인의 `appsToLoad` · `runnerOf`). 정의에 적혔지만 추가하지 않은 앱은 `droppedApps` 와 `missing` 으로 돌려준다. ⚠ 앱 칸이 없는 옛 정의는
 *    지금까지처럼 실행 주체가 추가한 앱을 모두 싣는다. 고치지 않은 에이전트가 말없이 앱을 잃지 않게 하려는 것이다. 붙이기는 걷었다.
 *    자리는 채널(코디네이터의 채널 세션 · 스레드 세션)이면 그 채널이다. 자리가 없는 세션(일정 · 웹훅 · 지금 실행)은
 *    끈 목록이 없어 설치한 것을 모두 싣는다. 배포 없이 여는 세션은 설치한 앱을 모두 싣고 독립 스킬은 싣지 않는다(2026-11-06 그대로).
 * ⚠ 세션이 선 자리는 세션의 기록에서 찾는다(`seatOfSession`). 모델이 넘긴 값으로 정하지 않는다. DB 가 실패하면 끈 것이 없는 것으로 보고 턴을 실행한다.
 * ⚠ 정의가 스킬을 적은 앱은 그 앱을 꺼도 스킬 플러그인을 짓는다(`skillApps`). 정의는 켜기의 대상이 아니다. 앱 서버는 끈 대로 싣지 않는다.
 * ⚠ 조직의 스킬은 폴더째(2026-11-07) 조직 앱마다 SDK 의 플러그인 하나(이름은 앱 번호)로 싣는다(2026-11-16). SDK 가 스킬을 `<플러그인>:<스킬 이름>` 으로 호출하므로
 *    세션이 보는 이름은 다른 앱의 스킬과 같은 `<앱 번호>:<이름>` 이다. 조직 앱을 끄면 그 안의 스킬도 모두 빠진다.
 */
export interface SeatLoad
{
    readonly apps: ReadonlyArray<AppManifest>;
    readonly skills: {
        readonly plugins: ReadonlyArray<{ readonly type: "local"; readonly path: string; readonly skipMcpDiscovery: true }>;
        readonly names: ReadonlyArray<string>;
    };
    /** 스킬 플러그인을 지을 앱. 실리는 앱과 에이전트 정의가 스킬을 적은 앱(꺼도)이다 */
    readonly skillApps: ReadonlyArray<AppManifest>;
    /** 그 세션의 자리에서 끈 것. 자리가 없는 세션은 `undefined` 다 */
    readonly off: TurnedOff | undefined;
    /** 정의에 적혔지만 실행 주체가 추가하지 않아 싣지 않은 앱(`not-installed`). `missing` 에도 들어 `apps.missing` 으로 알린다 */
    readonly droppedApps: ReadonlyArray<DroppedApp>;
    /**
     * 정의(앱 칸 · 스킬)가 가리키지만 실행 주체가 추가하지 않아 싣지 않은 앱 번호(2026-11-18). 턴은 `apps.missing` 으로 알린다. 정의는 정의일 뿐이고 무엇을 싣는지는
     * 실행 주체가 정한다
     */
    readonly missing: ReadonlyArray<string>;
}

/** 에이전트 정의의 스킬 한 줄(`custom` 은 `<앱 번호>:<스킬 이름>`) */
export interface DefinitionSkill
{
    readonly type: string;
    readonly skill_id: string;
}

/**
 * 정의의 스킬 가운데 옛 독립 스킬의 이름(`org:<이름>`)을 옮긴 조직 앱의 이름(`<앱 번호>:<이름>`)으로 바꾼다(2026-11-16). 정의의 버전은 고치지 않으므로
 * 이미 배포한 에이전트가 옮긴 뒤에도 같은 스킬을 싣게 턴마다 읽을 때 바꾼다. 읽지 못하면 그대로 둔다.
 */
export const withMovedSkills = async <T extends DefinitionSkill>(skills: ReadonlyArray<T>, config: KernelConfig): Promise<ReadonlyArray<T>> =>
{
    if (!skills.some((skill) => skill.type === "custom" && skill.skill_id.startsWith("org:")))
    {
        return skills;
    }

    const rename = legacySkillRename(await config.store.listSkills(config.tenantId, { archived: true }).catch(loggedAs("옛 스킬 이름 옮기기", [])));

    return skills.map((skill) => (skill.type === "custom" ? { ...skill, skill_id: rename(skill.skill_id) } : skill));
};

/** 세션이 선 채널. 채널 스레드의 세션은 그 뿌리 메시지의 채널이고, 코디네이터의 채널 세션은 머리에 적은 채널이다. 그 밖은 없다 */
const channelOfSeat = async (sessionId: string, config: KernelConfig): Promise<ChannelScope | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread !== undefined)
    {
        return thread.info.scope;
    }

    const record = await config.store.getSession(config.tenantId, sessionId);
    const mark = record === undefined ? undefined : channelMarkOf(record);

    return mark === undefined ? undefined : channelOfKey(mark.key);
};

/** 그 세션의 켜기 자리. 채널의 세션 → 그 채널, 그 밖은 `undefined` 다(DM 의 자리는 DM 과 함께 걷었다, 2026-11-17) */
export const seatOfSession = async (sessionId: string, config: KernelConfig): Promise<ToggleSeat | undefined> =>
    channelOfSeat(sessionId, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 세션이 선 채널을 찾지 못해 끈 목록 없이 실어요(${sessionId})`, error);

        return undefined;
    });

/** 그 자리에서 끈 것. 읽지 못하면 끈 것이 없다 */
export const turnedOffAt = async (seat: ToggleSeat, config: KernelConfig): Promise<TurnedOff> =>
    turnedOffOf(await config.store.listTurnedOff(config.tenantId, toggleSeatKey(seat)).catch((error: unknown) =>
    {
        console.error(`[kernel] 끈 커넥터 · 스킬을 읽지 못했어요(${toggleSeatKey(seat)})`, error);

        return [];
    }));

/** 에이전트 정의의 스킬이 가리키는 앱 번호 */
const definitionSkillApps = (skills: ReadonlyArray<DefinitionSkill>): ReadonlySet<string> =>
    new Set(skills.flatMap((skill) => (skill.type === "custom" && skill.skill_id.includes(":") ? [skill.skill_id.split(":")[0] ?? ""] : [])));

/**
 * 이 세션이 싣는 앱과 조직 앱의 스킬. `installed` 는 실행 주체가 추가한 앱이고(`listApps`, 설정에 실행 주체를 실어 읽는다), 조직 앱의 스킬도 실행 주체가 추가한
 * 조직 앱의 것만 싣는다(2026-11-18). 배포 없는 세션이면 추가한 앱을 모두 싣고 조직 앱의 스킬은 싣지 않는다
 */
export const seatLoad = async (
    sessionId: string,
    instance: { readonly id: string; readonly definitionSkills: ReadonlyArray<DefinitionSkill>; readonly definitionApps?: ReadonlyArray<string> } | undefined,
    installed: ReadonlyArray<AppManifest>,
    config: KernelConfig,
): Promise<SeatLoad> =>
{
    if (instance === undefined)
    {
        return { apps: installed, skills: { plugins: [], names: [] }, skillApps: installed, off: undefined, droppedApps: [], missing: [] };
    }

    const seat = await seatOfSession(sessionId, config);
    const off = seat === undefined ? undefined : await turnedOffAt(seat, config);
    const isOff = (kind: "apps" | "skills", id: string): boolean => off?.[kind].has(id) === true;
    const named = definitionSkillApps(instance.definitionSkills);
    // ⚠ 실행 주체가 추가한 조직 앱(보관하지 않은 것). 커넥터를 잇지 않은 조직 앱은 `installed` 에 없어 따로 읽는다
    const addedOrgApps = new Set((await myInstallations(config)).filter((row) => row.source?.kind === "org" && row.source.archived !== true).map((row) => row.manifest.id));
    const loaded = new Set([...installed.map((app) => app.id), ...addedOrgApps]);
    // ⚠ 정의의 앱 칸은 실행 주체가 추가한 앱 가운데서 고른다(2026-11-18). 추가하지 않은 앱은 `not-installed` 로 빠지고 `apps.missing` 으로 알린다
    const listed = appsToLoad(instance.definitionApps === undefined ? {} : { apps: instance.definitionApps }, [...loaded]);
    const chosen = installed.filter((app) => listed.ids.includes(app.id));
    // ⚠ 조직 앱을 끄면 그 스킬도 빠진다. 정의가 그 앱의 스킬을 적었으면 앱을 꺼도 싣는다(설치한 앱의 스킬과 같은 규칙). 정의의 앱 칸이 고르지 않은 조직 앱의 스킬은 싣지 않는다
    const skills = (await config.store.listSkills(config.tenantId))
        .filter((skill) => addedOrgApps.has(skill.appId) && ((listed.ids.includes(skill.appId) && !isOff("apps", skill.appId)) || named.has(skill.appId)) && !isOff("skills", `${skill.appId}:${skill.name}`))
        .map((skill) => skill.id);

    return {
        apps: chosen.filter((app) => !isOff("apps", app.id)),
        skills: await orgSkillPlugin(skills, config),
        skillApps: installed.filter((app) => (listed.ids.includes(app.id) && !isOff("apps", app.id)) || named.has(app.id)),
        off,
        droppedApps: listed.dropped,
        missing: [...new Set([...[...named].filter((appId) => appId !== "" && !loaded.has(appId)), ...listed.dropped.map((dropped) => dropped.appId)])].sort(),
    };
};

/** 에이전트 정의에 적혔지만 이 턴에 싣지 않은 앱 모두. 설치하지 않은 앱과, 실었지만 연결하지 않아 SDK 에 넘기지 않은 앱(`appTurn` 의 `unconnected`)이다 */
export const droppedAppsOf = (load: Pick<SeatLoad, "droppedApps">, turn: { readonly unconnected: ReadonlyArray<string> }): ReadonlyArray<DroppedApp> =>
    [...load.droppedApps, ...turn.unconnected.map((appId) => ({ appId, reason: "not-connected" as const }))];

/** 버전의 파일을 모두 읽는다. 경로가 서지 않거나 바이트를 찾지 못한 파일이 하나라도 있으면 `undefined` 다 */
const readAll = async (version: SkillVersion, config: KernelConfig): Promise<ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }> | undefined> =>
{
    const files: Array<{ readonly path: string; readonly bytes: Uint8Array }> = [];

    for (const file of skillFilesOf(version))
    {
        // ⚠ 경로도 폴더에 그대로 쓰므로 올릴 때의 검사와 별개로 여기서 다시 잰다
        const read = validSkillPath(file.path) ? await skillFileBytes(version, file.path, config) : undefined;

        if (read === undefined)
        {
            return undefined;
        }

        files.push({ path: file.path, bytes: read.bytes });
    }

    return files;
};

interface PickedSkill
{
    readonly appId: string;
    readonly name: string;
    readonly version: SkillVersion;
    readonly files: ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }>;
}

/** 조직 앱 하나의 스킬들을 플러그인 폴더 하나로 쓴다. 같은 버전들이면 같은 폴더이고, 짓지 못하면 `undefined` 다 */
const appPlugin = (appId: string, picked: ReadonlyArray<PickedSkill>, config: KernelConfig): SeatLoad["skills"]["plugins"][number] | undefined =>
{
    const ordered = [...picked].sort((left, right) => left.name.localeCompare(right.name));
    const fingerprint = ordered.map((each) => ({ name: each.name, files: skillFilesOf(each.version).map((file) => [file.path, file.sha256]) }));
    const hash = createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex").slice(0, 16);
    const dir = join(config.root, ".sessions", "plugins", config.tenantId, appId, hash);
    const files = [
        ...ordered.flatMap((each) => each.files.map((file) => ({ path: `skills/${each.name}/${file.path}`, bytes: file.bytes }))),
        { path: ".claude-plugin/plugin.json", bytes: new TextEncoder().encode(`${JSON.stringify({ name: appId, version: "1.0.0", description: "조직 앱의 스킬" }, null, 2)}\n`) },
    ];

    // ⚠ 폴더가 있어도 싣기 전마다 승인한 글과 견주고 다르면 다시 짓는다(`plugin-folder.ts`, Vercel 보안 리뷰 #29). 짓지 못하면 그 앱의 스킬만 싣지 않는다
    return ensurePlugin(dir, files) ? { type: "local", path: dir, skipMcpDiscovery: true } : undefined;
};

/**
 * 승인한 지금 버전의 조직 스킬을 조직 앱마다 플러그인 폴더 하나로 쓴다(2026-11-16). 플러그인의 이름이 앱 번호라 세션이 보는 이름은 `<앱 번호>:<이름>` 이다.
 *
 * ⚠ 앱 번호와 스킬 이름은 폴더 이름으로 쓰므로 만들 때의 검사와 별개로 여기서도 거른다(`validAppId` · `validSkillName`).
 */
export const orgSkillPlugin = async (skillIds: ReadonlyArray<string>, config: KernelConfig): Promise<SeatLoad["skills"]> =>
{
    const picked: Array<PickedSkill> = [];

    for (const id of skillIds)
    {
        const skill = await config.store.getSkill(config.tenantId, id);

        if (skill === undefined || skill.archived || !validSkillName(skill.name) || !validAppId(skill.appId))
        {
            continue;
        }

        const versions = await config.store.listSkillVersions(config.tenantId, id);
        const current = currentVersionOf(versions);
        const found = versions.find((each) => each.version === current);

        if (found === undefined)
        {
            continue;
        }

        // ⚠ 버전의 파일을 모두 읽은 스킬만 싣는다. 하나라도 읽지 못하면 그 스킬을 빼고, 빠진 채로 폴더를 굳혀 두지 않는다(바이트가 돌아오면 다음 턴에 다시 짓는다)
        const files = await readAll(found, config);

        if (files === undefined)
        {
            console.warn(`[kernel] 스킬을 싣지 못했어요(${skill.name}). 버전의 파일을 읽지 못했어요`);

            continue;
        }

        picked.push({ appId: skill.appId, name: skill.name, version: found, files });
    }

    const apps = [...new Set(picked.map((each) => each.appId))].sort();
    const built = apps.flatMap((appId) =>
    {
        const mine = picked.filter((each) => each.appId === appId);
        const plugin = appPlugin(appId, mine, config);

        return plugin === undefined ? [] : [{ plugin, names: [...mine].sort((left, right) => left.name.localeCompare(right.name)).map((each) => `${appId}:${each.name}`) }];
    });

    return { plugins: built.map((each) => each.plugin), names: built.flatMap((each) => each.names) };
};
