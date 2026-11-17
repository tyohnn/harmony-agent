import { channelKey, channelOfKey, seesChannel, turnedOffOf, type Actor, type ChannelMessage } from "@os-playground/agents";
import type { Mention } from "@os-playground/session";

import { rosterOf, type FullRoster } from "./access";
import { purposeOf } from "./channel-purpose";
import type { KernelConfig } from "./config";
import { listApps } from "./apps";
import { listSpace, listSpaces, readDriveFile } from "./drive";
import { scopeOf, spaceId } from "./system-tools/drive";
import { dmInstance, dmTurnedOff } from "./toggles";

/**
 * 멘션의 문맥(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 * 사람이 입력칸에서 `@` 로 선택한 파일 · 채널 · 앱을 그 턴에 넣는다.
 *
 * ⚠ **DM 과 DM 스레드에서만 넣는다.** 청중이 그 사람 하나라서 그 사람의 자격으로 읽어도 그 사람이 볼 수 없는 것을 꺼내지 않는다(12b). 채널의
 *    세션은 청중이 넓어 사람의 자격으로 읽으면 다른 구성원에게 새므로 넣지 않는다.
 * ⚠ **그 말을 보낸 이가 DM 을 연 사람일 때만 넣는다.** 조직 소유자는 남의 DM 을 보고 말을 보낼 수 있는데, 그 말의 멘션을 DM 을 연 사람의
 *    자격으로 읽으면 소유자가 그 사람의 파일을 꺼내게 된다(보안 리뷰 2026-11-08).
 * ⚠ 파일은 팀 · 프로젝트 · 공용 공간의 것만 넣는다(`MENTION_SPACES`, 입력칸의 후보와 같다). 에이전트 · DM 공간은 그 대화의 청중이 덮는
 *    범위가 따로 정해져 있어(`audience.ts`) 멘션으로 넓히지 않는다.
 * ⚠ 한 말에 `MENTION_LIMIT` 개까지 넣고 나머지는 버린다.
 * ⚠ **멘션은 사람의 메시지(`user.said`)에 담겨 녹화와 재생에서 같은 말로 남고, 읽은 텍스트는 모델 입력 앞에만 붙는다.** 이벤트에는 선택한 것의 위치만 있다.
 * ⚠ 파일은 텍스트 파일만 넣고 한 파일에 `FILE_LIMIT` 자까지다. 읽지 못하면(없거나 그 사람이 볼 수 없거나 텍스트가 아니면) 넣지 않고 그 사실만 적는다.
 *    채널은 그 사람이 볼 수 있을 때만 목적과 최근 본문 `CHANNEL_LINES` 줄을 넣는다.
 * ⚠ 앱은 텍스트를 넣지 않고, 도구 검색 뒤로 미루던 앱을 그 턴에 곧바로 로드하게 한다(`app-turn.ts` 의 `alwaysLoadOf`).
 */
export const FILE_LIMIT = 20_000;

export const CHANNEL_LINES = 20;

export const MENTION_LIMIT = 10;

/** 멘션으로 선택할 수 있는 공간의 종류 */
export const MENTION_SPACES: ReadonlySet<string> = new Set(["org", "team", "project"]);

export interface MentionContext
{
    /** DM 이나 DM 스레드인가. 앱을 도구 검색 뒤로 미룰지도 이것이 정한다 */
    readonly dm: boolean;
    /** 모델 입력 앞에 붙일 텍스트. 넣을 것이 없으면 없다 */
    readonly text?: string;
    /** 그 턴에 곧바로 로드할 앱 */
    readonly apps: ReadonlySet<string>;
}

const nameOf = (author: Actor, people: ReadonlyMap<string, string>, instances: ReadonlyMap<string, string>): string =>
    author.type === "user" ? (people.get(author.userId) ?? "사람") : (instances.get(author.instanceId) ?? "에이전트");

const fileBlock = async (mention: Extract<Mention, { kind: "file" }>, userId: string, config: KernelConfig): Promise<string> =>
{
    const scope = scopeOf(mention.space);
    const read = MENTION_SPACES.has(scope.kind) ? await readDriveFile(scope, mention.path, { type: "user_actor", userId }, config) : undefined;

    if (read === undefined)
    {
        return `- 파일 「${mention.label}」: 읽을 수 없어 싣지 않았다.`;
    }

    if (read.content === null)
    {
        return `- 파일 「${mention.label}」: 글 파일이 아니라 싣지 않았다. drive_read 로 형식과 크기를 볼 수 있다.`;
    }

    const clipped = read.content.length > FILE_LIMIT ? `${read.content.slice(0, FILE_LIMIT)}\n…(뒷부분 줄임)` : read.content;

    return [`### 파일 「${mention.label}」(${mention.space} · ${mention.path})`, "```", clipped, "```"].join("\n");
};

const channelBlock = async (mention: Extract<Mention, { kind: "channel" }>, userId: string, roster: FullRoster, config: KernelConfig): Promise<string> =>
{
    const scope = channelOfKey(mention.channel);

    if (scope === undefined || !seesChannel(roster, { type: "user", userId }, scope))
    {
        return `- 채널 「${mention.label}」: 볼 수 없어 싣지 않았다.`;
    }

    const [purpose, messages, instances, members] = await Promise.all([
        purposeOf(scope, config),
        config.store.listChannelMessages(config.tenantId, scope),
        config.store.listInstances(config.tenantId),
        config.store.listMembers(config.tenantId),
    ]);
    const names = new Map(instances.map((instance) => [instance.id, instance.name]));
    const people = new Map(members.map((member) => [member.userId, member.name ?? "사람"]));
    const recent = [...messages].sort((left: ChannelMessage, right: ChannelMessage) => left.at.localeCompare(right.at)).slice(-CHANNEL_LINES);

    return [
        `### 채널 「${mention.label}」`,
        ...(purpose === undefined || purpose === "" ? [] : [`목적: ${purpose}`]),
        ...(recent.length === 0 ? ["(본문이 비어 있다)"] : recent.map((message) => `- ${message.at} ${nameOf(message.author, people, names)}: ${message.text.replace(/\s+/g, " ").trim()}`)),
    ].join("\n");
};

/** 그 턴에 넣을 멘션의 문맥. DM 이 아니거나, 보낸 이가 DM 을 연 사람이 아니거나, 멘션이 없으면 텍스트가 없다 */
export const mentionContext = async (all: ReadonlyArray<Mention>, sessionId: string, sender: string | undefined, config: KernelConfig): Promise<MentionContext> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);
    const dm = record !== undefined && (record.header.dm === true || record.header.dmThread !== undefined) && record.openedBy !== undefined;
    const userId = record?.openedBy;
    const mentions = all.slice(0, MENTION_LIMIT);

    if (!dm || userId === undefined || sender !== userId || mentions.length === 0)
    {
        return { dm, apps: new Set() };
    }

    const roster = await rosterOf(config);
    const blocks = await Promise.all(mentions.map((mention) =>
    {
        switch (mention.kind)
        {
            case "file":
                return fileBlock(mention, userId, config);
            case "channel":
                return channelBlock(mention, userId, roster, config);
            case "app":
                return Promise.resolve(`- 앱 「${mention.label}」: 이 턴에 도구를 곧바로 실었다.`);
        }
    }));

    return {
        dm,
        text: ["## 사람이 선택한 것", "사람이 이 말과 함께 선택한 파일 · 채널 · 앱이다. 필요한 만큼만 읽고 쓴다.", ...blocks].join("\n\n"),
        apps: new Set(mentions.flatMap((mention) => (mention.kind === "app" ? [mention.appId] : []))),
    };
};

/** 입력칸의 `@` 목록에 서는 후보 하나. 선택하면 그대로 멘션이 된다(`label` 이 칩의 이름, `detail` 이 목록의 둘째 칸) */
export type MentionCandidate = Mention & { readonly detail: string };

/** 목록에 담는 파일의 상한. 넘으면 앞에서부터 자른다 */
export const CANDIDATE_FILES = 200;

/**
 * 호출한 사람이 `@` 로 선택할 수 있는 것: 읽을 수 있는 공간(공용 · 팀 · 프로젝트)의 파일, 볼 수 있는 채널, 설치한 앱 가운데 그 사람이 그 배포와의 DM 에서 끄지 않은 것.
 *
 * ⚠ 판정은 드라이브 API 와 채널의 보는 판정을 그대로 지난다. 사람이 아니면 빈 목록이다. 에이전트 · DM 공간의 파일은 넣지 않는다
 *    (`readableSpaces` 가 넣지 않는 공간이다).
 */
export const mentionCandidates = async (config: KernelConfig, instanceId?: string): Promise<ReadonlyArray<MentionCandidate>> =>
{
    if (config.principal.kind !== "person")
    {
        return [];
    }

    const userId = config.principal.userId;
    const [spaces, roster, teams, projects, installed, off] = await Promise.all([
        listSpaces({ type: "user_actor", userId }, config),
        rosterOf(config),
        config.store.listTeams(config.tenantId),
        config.store.listProjects(config.tenantId),
        listApps(config),
        dmInstance(instanceId, config).then((instance) => (instance === undefined ? turnedOffOf([]) : dmTurnedOff(userId, instance.id, config))),
    ]);
    // ⚠ 그 사람이 그 배포(주지 않으면 하모니)와의 DM 에서 끈 앱은 선택할 수 없다. DM 의 턴이 로드하지 않기 때문이다(2026-11-11, `toggles.ts`)
    const apps = installed.filter((app) => !off.apps.has(app.id));
    const listed = await Promise.all((spaces ?? []).filter((space) => MENTION_SPACES.has(space.scope.kind)).map(async (space) => ({ space, entries: (await listSpace(space.scope, { type: "user_actor", userId }, config)) ?? [] })));
    const files = listed.flatMap(({ space, entries }) => entries.filter((entry) => entry.shared === undefined).map((entry): MentionCandidate => ({
        kind: "file",
        space: spaceId(space.scope),
        path: entry.path,
        label: entry.path.split("/").at(-1) ?? entry.path,
        detail: `${space.name} · ${entry.path}`,
    }))).slice(0, CANDIDATE_FILES);
    const channels = [
        ...teams.map((team) => ({ scope: { kind: "team" as const, teamId: team.id }, name: team.name })),
        ...projects.map((project) => ({ scope: { kind: "project" as const, projectId: project.id }, name: project.name })),
    ].filter(({ scope }) => seesChannel(roster, { type: "user", userId }, scope)).map(({ scope, name }): MentionCandidate => ({
        kind: "channel",
        channel: channelKey(scope),
        label: name,
        detail: scope.kind === "team" ? "팀 채널" : "프로젝트 채널",
    }));

    return [...files, ...channels, ...apps.map((app): MentionCandidate => ({ kind: "app", appId: app.id, label: app.name, detail: "앱" }))];
};
