import { createHash } from "node:crypto";
import { join } from "node:path";

import { channelOfKey, currentVersionOf, toggleSeatKey, turnedOffOf, validSkillName, validSkillPath, type ChannelScope, type SkillVersion, type ToggleSeat, type TurnedOff } from "@os-playground/agents";
import type { AppManifest } from "@os-playground/apps";

import { threadOfSession } from "./channel-context";
import { channelMarkOf } from "./channel-session";
import type { KernelConfig } from "./config";
import { ensurePlugin } from "./plugin-folder";
import { skillFileBytes, skillFilesOf } from "./skill-folders";

/**
 * 세션 턴이 로드하는 앱과 독립 스킬(2026-11-11, `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`).
 *
 * ⚠ **배포의 세션은 조직이 설치한 앱과 보관하지 않은 독립 스킬을 모두 로드하고, 그 세션이 선 자리(`ToggleSeat`)에서 끈 것만 뺀다.** 붙이기는 없앴다.
 *    자리는 DM · DM 스레드면 (배포, DM 을 연 사람), 채널(코디네이터의 채널 세션 · 스레드 세션)이면 그 채널이다. 자리가 없는 세션(일정 · 웹훅 · 지금 실행)은
 *    끈 목록이 없어 설치한 것을 모두 로드한다. 배포 없이 여는 세션은 설치한 앱을 모두 로드하고 독립 스킬은 로드하지 않는다(2026-11-06 그대로).
 * ⚠ 세션이 선 자리는 세션의 기록에서 찾는다(`seatOfSession`). 모델이 넘긴 값으로 정하지 않는다. DB 가 실패하면 끈 것이 없는 것으로 보고 턴을 실행한다.
 * ⚠ 정의가 스킬을 적은 앱은 그 앱을 꺼도 스킬 플러그인을 짓는다(`skillApps`). 정의는 켜기의 대상이 아니다. 앱 서버는 끈 대로 로드하지 않는다.
 * ⚠ 독립 스킬은 폴더째(2026-11-07) SDK 의 플러그인 하나(이름 `org`)로 로드한다. SDK 가 스킬을 `<플러그인>:<스킬 이름>` 으로 호출하므로 세션이 보는 이름은 `org:<이름>` 이다.
 */
export interface SeatLoad
{
    readonly apps: ReadonlyArray<AppManifest>;
    readonly skills: {
        readonly plugins: ReadonlyArray<{ readonly type: "local"; readonly path: string; readonly skipMcpDiscovery: true }>;
        readonly names: ReadonlyArray<string>;
    };
    /** 스킬 플러그인을 지을 앱. 로드되는 앱과 정의가 스킬을 적은 앱(꺼도)이다 */
    readonly skillApps: ReadonlyArray<AppManifest>;
    /** 그 세션의 자리에서 끈 것. 자리가 없는 세션은 `undefined` 다 */
    readonly off: TurnedOff | undefined;
}

/** 정의의 스킬 한 줄(`custom` 은 `<앱 번호>:<스킬 이름>`) */
export interface DefinitionSkill
{
    readonly type: string;
    readonly skill_id: string;
}

/** DM 이나 DM 스레드면 그 DM 을 연 사람. 아니면 `undefined` 다 */
const dmOpenerOf = (record: { readonly header: { readonly dm?: boolean; readonly dmThread?: unknown }; readonly openedBy?: string } | undefined): string | undefined =>
    record !== undefined && (record.header.dm === true || record.header.dmThread !== undefined) ? record.openedBy : undefined;

/** 세션이 선 채널. 채널 스레드의 세션은 그 뿌리 메시지의 채널이고, 코디네이터의 채널 세션은 헤더에 적은 채널이다. 그 밖은 없다 */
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

/** 그 세션의 켜기 자리. DM · DM 스레드 → (배포, 연 사람), 채널의 세션 → 그 채널, 그 밖은 `undefined` 다 */
export const seatOfSession = async (sessionId: string, config: KernelConfig): Promise<ToggleSeat | undefined> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const opener = dmOpenerOf(record);

    if (opener !== undefined && record?.instanceId !== undefined)
    {
        return { kind: "dm", instanceId: record.instanceId, userId: opener };
    }

    return channelOfSeat(sessionId, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 세션이 선 채널을 찾지 못해 끈 목록 없이 로드해요(${sessionId})`, error);

        return undefined;
    });
};

/** 그 자리에서 끈 것. 읽지 못하면 끈 것이 없다 */
export const turnedOffAt = async (seat: ToggleSeat, config: KernelConfig): Promise<TurnedOff> =>
    turnedOffOf(await config.store.listTurnedOff(config.tenantId, toggleSeatKey(seat)).catch((error: unknown) =>
    {
        console.error(`[kernel] 끈 커넥터 · 스킬을 읽지 못했어요(${toggleSeatKey(seat)})`, error);

        return [];
    }));

/** 정의의 스킬이 가리키는 앱 번호 */
const definitionSkillApps = (skills: ReadonlyArray<DefinitionSkill>): ReadonlySet<string> =>
    new Set(skills.flatMap((skill) => (skill.type === "custom" && skill.skill_id.includes(":") ? [skill.skill_id.split(":")[0] ?? ""] : [])));

/** 이 세션이 로드하는 앱과 독립 스킬. 배포 없는 세션이면 설치한 앱을 모두 로드하고 독립 스킬은 로드하지 않는다 */
export const seatLoad = async (
    sessionId: string,
    instance: { readonly id: string; readonly definitionSkills: ReadonlyArray<DefinitionSkill> } | undefined,
    installed: ReadonlyArray<AppManifest>,
    config: KernelConfig,
): Promise<SeatLoad> =>
{
    if (instance === undefined)
    {
        return { apps: installed, skills: { plugins: [], names: [] }, skillApps: installed, off: undefined };
    }

    const seat = await seatOfSession(sessionId, config);
    const off = seat === undefined ? undefined : await turnedOffAt(seat, config);
    const isOff = (kind: "apps" | "skills", id: string): boolean => off?.[kind].has(id) === true;
    const named = definitionSkillApps(instance.definitionSkills);
    const skills = (await config.store.listSkills(config.tenantId)).filter((skill) => !isOff("skills", `org:${skill.name}`)).map((skill) => skill.id);

    return {
        apps: installed.filter((app) => !isOff("apps", app.id)),
        skills: await orgSkillPlugin(skills, config),
        skillApps: installed.filter((app) => !isOff("apps", app.id) || named.has(app.id)),
        off,
    };
};

/** 버전의 파일을 모두 읽는다. 경로가 서지 않거나 바이트를 찾지 못한 파일이 하나라도 있으면 `undefined` 다 */
const readAll = async (version: SkillVersion, config: KernelConfig): Promise<ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }> | undefined> =>
{
    const files: Array<{ readonly path: string; readonly bytes: Uint8Array }> = [];

    for (const file of skillFilesOf(version))
    {
        // ⚠ 경로도 폴더에 그대로 쓰므로 올릴 때의 검사와 별개로 여기서 다시 검사한다
        const read = validSkillPath(file.path) ? await skillFileBytes(version, file.path, config) : undefined;

        if (read === undefined)
        {
            return undefined;
        }

        files.push({ path: file.path, bytes: read.bytes });
    }

    return files;
};

/** 승인한 지금 버전의 독립 스킬을 폴더째 플러그인 폴더 하나로 쓴다. 같은 버전들이면 같은 폴더이고, 로드하기 전마다 승인한 텍스트와 비교한다 */
export const orgSkillPlugin = async (skillIds: ReadonlyArray<string>, config: KernelConfig): Promise<SeatLoad["skills"]> =>
{
    const picked: Array<{ readonly name: string; readonly version: SkillVersion; readonly files: ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }> }> = [];

    for (const id of skillIds)
    {
        const skill = await config.store.getSkill(config.tenantId, id);

        // ⚠ 이름은 폴더 이름으로 쓰므로 만들 때의 검사와 별개로 여기서도 거른다
        if (skill === undefined || skill.archived || !validSkillName(skill.name))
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

        // ⚠ 버전의 파일을 모두 읽은 스킬만 로드한다. 하나라도 읽지 못하면 그 스킬을 빼고, 빠진 채로 폴더를 굳혀 두지 않는다(바이트가 돌아오면 다음 턴에 다시 짓는다)
        const files = await readAll(found, config);

        if (files === undefined)
        {
            console.warn(`[kernel] 스킬을 로드하지 못했어요(${skill.name}). 버전의 파일을 읽지 못했어요`);

            continue;
        }

        picked.push({ name: skill.name, version: found, files });
    }

    if (picked.length === 0)
    {
        return { plugins: [], names: [] };
    }

    const ordered = [...picked].sort((left, right) => left.name.localeCompare(right.name));
    const fingerprint = ordered.map((each) => ({ name: each.name, files: skillFilesOf(each.version).map((file) => [file.path, file.sha256]) }));
    const hash = createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex").slice(0, 16);
    const dir = join(config.root, ".sessions", "plugins", config.tenantId, "org", hash);
    const files = [
        ...ordered.flatMap((each) => each.files.map((file) => ({ path: `skills/${each.name}/${file.path}`, bytes: file.bytes }))),
        { path: ".claude-plugin/plugin.json", bytes: new TextEncoder().encode(`${JSON.stringify({ name: "org", version: "1.0.0", description: "조직의 독립 스킬" }, null, 2)}\n`) },
    ];

    // ⚠ 폴더가 있어도 로드하기 전마다 승인한 텍스트와 비교하고 다르면 다시 짓는다(`plugin-folder.ts`, Vercel 보안 리뷰 #29). 짓지 못하면 독립 스킬만 로드하지 않는다
    if (!ensurePlugin(dir, files))
    {
        return { plugins: [], names: [] };
    }

    return { plugins: [{ type: "local", path: dir, skipMcpDiscovery: true }], names: ordered.map((file) => `org:${file.name}`) };
};
