import { createHash } from "node:crypto";
import { join } from "node:path";

import { channelOfKey, currentVersionOf, loadedApps, loadedSkills, validSkillName, validSkillPath, type ChannelScope, type SkillVersion } from "@os-playground/agents";
import type { AppManifest } from "@os-playground/apps";

import { loadedForSeat } from "./attach";
import { threadOfSession } from "./channel-context";
import { channelMarkOf } from "./channel-session";
import type { KernelConfig } from "./config";
import { ensurePlugin } from "./plugin-folder";
import { skillFileBytes, skillFilesOf } from "./skill-folders";

/**
 * 세션 차례가 싣는 것은 붙이기가 정한다(2026-11-06, `docs/decisions/2026-11-06-앱과-독립-스킬은-팀-프로젝트-에이전트에-붙인다.md`).
 *
 * ⚠ **배포가 있는 세션만 붙은 것의 합을 싣는다.** 어디에도 붙이지 않은 앱은 싣지 않는다. 배포 없이 여는 일반 세션은 붙을 자리가 없어 지금처럼
 *    설치한 앱을 모두 싣고, 독립 스킬은 싣지 않는다(사람의 결정, 2026-11-06).
 * ⚠ 세션이 선 채널은 세션의 기록에서 찾는다(`channelOfSeat`). 모델이 넘긴 값으로 정하지 않는다.
 * ⚠ 독립 스킬은 폴더째(2026-11-07) SDK 의 플러그인 하나(이름 `org`)로 싣는다. SDK 가 스킬을 `<플러그인>:<스킬 이름>` 으로 부르므로 세션이 보는 이름은 `org:<이름>` 이다.
 */
export interface SeatLoad
{
    readonly apps: ReadonlyArray<AppManifest>;
    readonly skills: {
        readonly plugins: ReadonlyArray<{ readonly type: "local"; readonly path: string; readonly skipMcpDiscovery: true }>;
        readonly names: ReadonlyArray<string>;
    };
}

/** 이 세션이 싣는 앱과 독립 스킬. 배포 없는 세션이면 설치한 앱을 모두 싣고 독립 스킬은 싣지 않는다 */
export const seatLoad = async (sessionId: string, instanceId: string | undefined, installed: ReadonlyArray<AppManifest>, config: KernelConfig): Promise<SeatLoad> =>
{
    if (instanceId === undefined)
    {
        return { apps: installed, skills: { plugins: [], names: [] } };
    }

    // ⚠ 채널을 찾지 못하면 채널이 아닌 배포 자리만 본다. 프로젝트 · 팀에 붙은 것이 더 실리는 쪽이 아니라 덜 실리는 쪽으로 어긋난다
    const channel = await channelOfSeat(sessionId, config).catch((error: unknown) =>
    {
        console.error(`[kernel] 세션이 선 채널을 찾지 못해 배포 자리만 봐요(${sessionId})`, error);

        return undefined;
    });
    const loaded = await loadedForSeat({ instanceId, ...(channel === undefined ? {} : { channel }) }, config);
    const appIds = new Set(loadedApps(loaded));

    return { apps: installed.filter((app) => appIds.has(app.id)), skills: await orgSkillPlugin(loadedSkills(loaded), config) };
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

/** 판의 파일을 모두 읽는다. 경로가 서지 않거나 바이트를 찾지 못한 파일이 하나라도 있으면 `undefined` 다 */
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

/** 승인한 지금 판의 독립 스킬을 폴더째 플러그인 폴더 하나로 쓴다. 같은 판들이면 같은 폴더이고, 싣기 전마다 승인한 글과 견준다 */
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

        // ⚠ 판의 파일을 모두 읽은 스킬만 싣는다. 하나라도 읽지 못하면 그 스킬을 빼고, 빠진 채로 폴더를 굳혀 두지 않는다(바이트가 돌아오면 다음 차례에 다시 짓는다)
        const files = await readAll(found, config);

        if (files === undefined)
        {
            console.warn(`[kernel] 스킬을 싣지 못했어요(${skill.name}). 판의 파일을 읽지 못했어요`);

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

    // ⚠ 폴더가 있어도 싣기 전마다 승인한 글과 견주고 다르면 다시 짓는다(`plugin-folder.ts`, Vercel 보안 리뷰 #29). 짓지 못하면 독립 스킬만 싣지 않는다
    if (!ensurePlugin(dir, files))
    {
        return { plugins: [], names: [] };
    }

    return { plugins: [{ type: "local", path: dir, skipMcpDiscovery: true }], names: ordered.map((file) => `org:${file.name}`) };
};
