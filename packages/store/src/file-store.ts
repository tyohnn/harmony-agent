import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { bodyMediaType, emptyLedger, withOrgApps, withoutOrgScoped, withOwnedAgents, withOwnedEnvironments, withoutTaskThreads, withPlanTasks, withSessionWork, isTenantEvent, isTranscriptEntry, memoryStore, storedConfig, turnShelf, type Actor, type DriveBody, type DriveFile, type FileVersion, type AgentInstance, type LedgerState, type LegacySession, type LegacyThreadClosure, type Store, type StoredPlanItem, type TenantEvent, type UpkeepStore } from "@os-playground/agents";
import { readConnectorAuth, withoutRetiredKeys, type AppGrant, type Connector } from "@os-playground/apps";
import { RecordingEntry } from "@os-playground/session";
import { Option, Schema } from "effect";

/**
 * 파일 DB. DB 없이 실행되는 개발용이다. 메모리 DB 에 갈고리를 걸어, 바뀔 때마다 상태를 `ledger.json` 에 쓰고 이벤트는
 * `events/<세션 번호>.jsonl` 에 덧붙인다.
 *
 * ⚠ **창과 콘솔이 같은 폴더를 쓴다(7d).** 호출할 때마다 `ledger.json` 이 남의 손으로 바뀌었는지(inode · 크기 · 수정 시각)를 보고, 바뀌었으면 파일에서
 *    다시 읽는다. 그래서 콘솔에서 낸 앱이 창의 스토어에 선다. 다만 두 서버가 같은 순간에 쓰면 나중에 쓴 상태가 이기고, 잠금(`lockAppCredential`)도
 *    프로세스 안에서만 지킨다. 개발용이다. 여럿이 함께 쓰려면 Postgres DB 를 쓴다.
 * ⚠ 읽지 못하는 상태 파일은 빈 DB 로 시작하지 않고 던진다. 조용히 비우면 지난 세션이 사라진 것처럼 보인다.
 * ⚠ 지난 모양의 DB 는 읽을 때 지금 모양으로 채운다. 8단계 전의 고용한 에이전트에는 상태가 없어서 활성으로 보고, 7d-3 전의 동의는 대화 공유를 꺼짐으로 보며,
 *    2026-11-18 전의 커넥터의 API 키 인증은 로그인으로 보고 금고의 옛 API 키 줄은 걷는다(`readConnectorAuth` · `withoutRetiredKeys`).
 *    2026-11-18 에 걷은 것(고용한 에이전트의 칸 `schedule` · `hookTarget`, 표 `hookSecrets` · `appSubscriptions`)은 읽을 때 버려 다음 저장부터 적히지 않는다.
 * ⚠ **코디네이터가 에이전트가 아닌 프로젝트 행은 채우지 않고 던진다.** 사람이 코디네이터이거나 코디네이터가 없는 프로젝트다(10단계 전 ·
 *    2026-11-06 전). 조용히 고치면 누가 그 채널을 맡는지를 DB 가 멋대로 정하게 된다
 *    (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 * ⚠ 바이트 저장소 전의 드라이브는 파일과 버전에 글(`content`)을 그대로 들었다. 읽을 때 옮기기 전의 몸(`inline`)으로 읽고, 커널이 처음 읽을 때나
 *    옮기는 스크립트가 바이트 저장소로 옮긴다. 파일에는 다음 저장부터 지금 모양으로 적힌다.
 */
const decodeEntry = Schema.decodeUnknownOption(Schema.fromJsonString(RecordingEntry));

/** 바이트 저장소 전의 드라이브 파일과 버전. 몸 대신 글을 들었고 파일에는 형식이 없었다 */
type StoredDriveFile = Omit<DriveFile, "body" | "mediaType" | "fileId"> & { body?: DriveBody; mediaType?: string; fileId?: string; content?: string };
type StoredFileVersion = Omit<FileVersion, "body" | "fileId"> & { body?: DriveBody | null; fileId?: string; content?: string | null };

/**
 * 파일에 적힌 DB. 8단계 전의 고용한 에이전트에는 상태가 없고, 바이트 저장소 전의 드라이브에는 몸이 없으며, 7d-3 전의 동의에는 대화 공유가 없다.
 * 2026-11-06 전의 프로젝트에는 코디네이터가 없거나 사람일 수 있다. 2026-11-20 전의 파일에는 팀 · 팀 템플릿의 표와 팀 공간 · 팀 채널의 줄이 있다. 2026-11-18 전의 고용한 에이전트는 `instances` 에 있고,
 * 커넥터는 API 키 인증(`api_key` · `apiKey`)을 들 수 있다
 */
/** 칸이 팀을 가리키는가. 걷은 팀의 줄은 도메인의 모양에 없어 글로 견준다 */
const isTeam = (value: { readonly kind: string } | undefined): boolean => value?.kind === "team";

/** 걷은 팀의 표 이름(2026-11-20). 열 때 버린다 */
const TEAM_TABLES = ["teams", "projectTeams", "templates", "templateVersions", "teamTemplates"] as const;

/**
 * 파일에 남은 팀의 줄을 버린다(2026-11-20): 팀 · 팀 템플릿의 표, 팀 공간과 그 공간의 공유, 팀 채널의 메시지(계획은 2026-11-23 부터 `withPlanTasks` 가 프로젝트의 줄만 뿌리 작업으로 옮긴다),
 * 팀 채널의 세션(머리의 채널이 팀이거나 뿌리가 팀 채널의 메시지). 버린 공간의 번호(`gone`)를 함께 돌려줘 그 공간의 파일과 버전도 버리게 한다.
 *
 * ⚠ **Postgres 는 마이그레이션(`20261123001000`)이 팀의 표와 줄을 지웠지만, 파일 DB 에는 마이그레이션이 없어 이 거르기가 그 일을 맡는다**(2026-11-23).
 *    파일 DB 는 개발용이라 옛 `ledger.json` 의 팀 칸은 열 때 버리기만 하고, 다음 저장부터 파일에서도 사라진다. Postgres 처럼 버린 팀 공간의 바이트를
 *    지울 대기열(`byteSweep`)에 넣지는 않는다. 로컬 바이트 저장소(`.sessions/bytes`)에 남는 것은 개발 데이터이고 지워도 되는 폴더다.
 *    아직 열지 않은 옛 파일이 있을 수 있어 이 함수는 둔다. 거르는 것은 팀의 줄뿐이라 지금 모양의 파일에는 아무 일도 하지 않는다.
 * ⚠ 팀 채널의 세션을 남기면 채널도 연 사람도 없는 세션으로 읽혀 조직의 누구나 본다(보안 리뷰 2026-11-20). 그 세션의 이벤트 파일은 남아도 세션이 없어 읽히지 않는다.
 */
const withoutTeams = <T extends { spaces?: LedgerState["spaces"]; driveShares?: LedgerState["driveShares"]; channelMessages?: LedgerState["channelMessages"]; sessions?: LedgerState["sessions"] }>(stored: T): T & { readonly gone: ReadonlySet<string> } =>
{
    const kept: Record<string, unknown> = { ...stored };

    for (const table of TEAM_TABLES)
    {
        Reflect.deleteProperty(kept, table);
    }

    const spaces = Object.entries(stored.spaces ?? {});
    const gone = new Set(spaces.filter(([, space]) => isTeam(space.scope)).map(([id]) => id));
    const teamRoots = new Set((stored.channelMessages ?? []).filter((message) => isTeam(message.channel)).map((message) => message.id));
    const teamSession = (session: LegacySession): boolean =>
        (session.header.channel?.key.startsWith("team:") ?? false) || (session.threadId !== undefined && teamRoots.has(session.threadId));

    return {
        ...(kept as T),
        spaces: Object.fromEntries(spaces.filter(([id]) => !gone.has(id))),
        driveShares: Object.fromEntries(Object.entries(stored.driveShares ?? {}).filter(([, share]) => !gone.has(share.spaceId) && !gone.has(share.targetSpaceId))),
        channelMessages: (stored.channelMessages ?? []).filter((message) => !isTeam(message.channel)),
        sessions: Object.fromEntries(Object.entries(stored.sessions ?? {}).filter(([, session]) => !teamSession(session))),
        gone,
    };
};

/** 걷은 공간의 줄을 뺀다. 공간마다 둔 표(지금 파일 · 버전)가 쓴다 */
const withoutSpaces = <V>(bySpace: Record<string, V>, gone: ReadonlySet<string>): Record<string, V> => Object.fromEntries(Object.entries(bySpace).filter(([space]) => !gone.has(space)));

type StoredInstance = Omit<AgentInstance, "status"> & Partial<Pick<AgentInstance, "status">> & { readonly schedule?: unknown; readonly hookTarget?: string };

type StoredLedger = Omit<LedgerState, "projects" | "agentInstances" | "driveFiles" | "driveLog" | "appGrants" | "teams" | "connectors"> & {
    /** 2026-11-19 전의 실행 기록. 표를 지워(`20261119008000`) 읽을 때 버리고, 다음 저장부터는 적지 않는다 */
    runs?: unknown;
    /** 2026-11-23 전의 채널의 계획. 읽을 때 뿌리 작업으로 옮기고(`withPlanTasks`), 다음 저장부터는 적지 않는다 */
    planItems?: Record<string, StoredPlanItem>;
    connectors?: Record<string, Omit<Connector, "auth"> & { auth?: unknown }>;
    projects?: Record<string, Omit<LedgerState["projects"][string], "coordinator"> & { coordinator?: Actor }>;
    agentInstances?: Record<string, StoredInstance>;
    /** 2026-11-18 전의 이름. 읽을 때 `agentInstances` 로 옮기고, 다음 저장부터는 적지 않는다 */
    instances?: Record<string, StoredInstance>;
    /** 2026-11-18 에 걷은 고용한 에이전트의 웹훅 비밀과 앱 이벤트 구독. 읽을 때 버린다 */
    hookSecrets?: unknown;
    appSubscriptions?: unknown;
    driveFiles?: Record<string, Record<string, StoredDriveFile>>;
    driveLog?: Record<string, Array<StoredFileVersion>>;
    /** 2026-12-09 전의 뿌리 메시지마다의 끝남. 열 때 세션으로 옮기고(`withSessionWork`), 다음 저장부터는 적지 않는다 */
    threadClosures?: Record<string, LegacyThreadClosure>;
    appGrants?: Record<string, Omit<AppGrant, "shareConversations" | "userId"> & Partial<Pick<AppGrant, "shareConversations" | "userId">>>;
};

/**
 * 번호가 없던 파일의 번호. (공간, 경로)에서 늘 같은 번호를 지어, 다음 저장 전에 다시 열어도 같은 번호로 읽힌다. 모양은 uuid 다
 */
const legacyFileId = (spaceId: string, path: string): string =>
{
    const hex = createHash("sha256").update(`${spaceId}\u0000${path}`).digest("hex");

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

const fileBody = (row: StoredDriveFile): DriveBody => row.body ?? { kind: "inline", text: row.content ?? "" };

const versionBody = (row: StoredFileVersion): DriveBody | null => (row.body !== undefined ? row.body : typeof row.content === "string" ? { kind: "inline", text: row.content } : null);

const driveFileOf = (row: StoredDriveFile): DriveFile =>
{
    const { content: _content, ...rest } = row;

    return { ...rest, fileId: row.fileId ?? legacyFileId(row.spaceId, row.path), body: fileBody(row), mediaType: row.mediaType ?? bodyMediaType(fileBody(row), row.path) };
};

const versionOf = (row: StoredFileVersion): FileVersion =>
{
    const { content: _content, ...rest } = row;

    return { ...rest, fileId: row.fileId ?? legacyFileId(row.spaceId, row.path), body: versionBody(row) };
};

const isLedger = (value: unknown): value is StoredLedger =>
    typeof value === "object" && value !== null && "sessions" in value && "agents" in value && "memoryStores" in value;

/**
 * 상태 파일의 지금 버전. 없으면 `undefined` 다. 파일 시스템의 시각은 몇 밀리초 단위로 거칠어 같은 순간의 두 쓰기를 가르지 못하므로,
 * 이름을 바꿔 쓸 때마다 새로 받는 inode 와 크기를 함께 본다.
 */
const stamp = (file: string): string | undefined =>
{
    if (!existsSync(file))
    {
        return undefined;
    }

    const stat = statSync(file, { bigint: true });

    return `${stat.ino}:${stat.size}:${stat.mtimeNs}`;
};

/**
 * 조직의 이벤트 로그 파일(2026-11-19). 조직마다 `tenant-log/<조직>.jsonl` 에 한 줄씩 덧붙이고, 상태 파일(`ledger.json`)은 다시 쓰지 않는다.
 *
 * ⚠ 읽은 줄은 프로세스 안에 들고, 파일의 크기가 마지막으로 보거나 쓴 크기와 다르면(창과 콘솔이 같은 폴더를 쓴다) 다시 읽는다.
 * ⚠ 쓰다 끊긴 줄과 이 코드가 모르는 종류의 줄은 버린다.
 */
const tenantLogFiles = (logDir: string) =>
{
    const fileOf = (tenantId: string): string => join(logDir, `${tenantId}.jsonl`);
    const known = new Map<string, { size: number; events: Array<TenantEvent> }>();

    const sizeOf = (file: string): number => (existsSync(file) ? statSync(file).size : 0);

    const parse = (text: string): Array<TenantEvent> => text.split("\n").filter((line) => line !== "").flatMap((line) =>
    {
        try
        {
            const parsed: unknown = JSON.parse(line);

            return isTenantEvent(parsed) ? [parsed] : [];
        }
        catch
        {
            return [];
        }
    });

    const read = (tenantId: string): Array<TenantEvent> =>
    {
        const file = fileOf(tenantId);
        const size = sizeOf(file);
        const cached = known.get(tenantId);

        if (cached !== undefined && cached.size === size)
        {
            return cached.events;
        }

        const events = size === 0 ? [] : parse(readFileSync(file, "utf8"));

        known.set(tenantId, { size, events });

        return events;
    };

    return {
        appendTenantLog: (tenantId: string, event: TenantEvent): void =>
        {
            const events = read(tenantId);
            const line = `${JSON.stringify(event)}\n`;

            mkdirSync(logDir, { recursive: true });
            appendFileSync(fileOf(tenantId), line);
            known.set(tenantId, { size: sizeOf(fileOf(tenantId)), events: [...events, event] });
        },
        readTenantLog: (tenantId: string): ReadonlyArray<TenantEvent> => read(tenantId),
        replaceTenantLog: (tenantId: string, events: ReadonlyArray<TenantEvent>): void =>
        {
            const file = fileOf(tenantId);
            const draft = `${file}.${process.pid}.tmp`;

            mkdirSync(logDir, { recursive: true });
            writeFileSync(draft, events.map((event) => `${JSON.stringify(event)}\n`).join(""));
            renameSync(draft, file);
            known.set(tenantId, { size: sizeOf(file), events: [...events] });
        },
        tenantLogs: (): ReadonlyArray<string> => (existsSync(logDir) ? readdirSync(logDir).filter((name) => name.endsWith(".jsonl")).map((name) => name.slice(0, -".jsonl".length)) : []),
    };
};

export const fileStore = (dir: string): Store & UpkeepStore =>
{
    const eventsDir = join(dir, "events");
    const ledgerFile = join(dir, "ledger.json");
    const eventsFile = (sessionId: string): string => join(eventsDir, `${sessionId}.jsonl`);
    // ⚠ SDK 의 대화 기록은 세션마다 폴더 하나이고, 키(SDK 세션 · 하위 경로)는 해시로 파일 이름을 짓는다. 하위 경로의 `/` 가 폴더로 새지 않게 한다
    const transcriptsDir = (sessionId: string): string => join(dir, "transcripts", sessionId);
    const transcriptFile = (sessionId: string, key: string): string => join(transcriptsDir(sessionId), `${createHash("sha256").update(key).digest("hex")}.jsonl`);

    mkdirSync(eventsDir, { recursive: true });

    const logs = tenantLogFiles(join(dir, "tenant-log"));

    let seen = stamp(ledgerFile);
    // ⚠ 다른 프로세스가 파일을 바꿔 DB 를 다시 지어도 실행되는 턴(`os` 창구 · 대리 창구)은 남는다
    const shelf = turnShelf();

    const open = (): Store & UpkeepStore =>
    {
        const loaded: unknown = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, "utf8")) : emptyLedger();

        if (!isLedger(loaded))
        {
            throw new Error(`DB 파일을 읽지 못했어요: ${ledgerFile}`);
        }

        const stored = Object.entries(loaded.projects ?? {});
        const stray = stored.filter(([, row]) => row.coordinator?.type !== "instance").map(([key]) => key);

        if (stray.length > 0)
        {
            throw new Error(`DB 파일에 코디네이터가 에이전트가 아닌 프로젝트가 있어요: ${stray.join(", ")}. ${ledgerFile} 에서 그 프로젝트의 coordinator 를 고용한 에이전트({ "type": "instance", "instanceId": … })로 고친 뒤 다시 열어 주세요.`);
        }

        const projects = Object.fromEntries(stored.flatMap(([key, row]) => (row.coordinator?.type === "instance" ? [[key, { ...row, coordinator: row.coordinator }]] : [])));
        // ⚠ 옛 이름의 표와 새 이름의 표가 함께 있으면(옮긴 뒤 옛 코드가 다시 쓴 파일) 새 이름의 줄이 이긴다
        // ⚠ 로그를 상태 파일에 두던 때(2026-11-19 의 첫 모양)의 칸은 걷는다. 로그는 조직마다의 파일(`tenant-log/`)에 있다
        Reflect.deleteProperty(loaded, "tenantLog");

        const { instances: legacyInstances, hookSecrets: _secrets, appSubscriptions: _subscriptions, runs: _runs, planItems, ...rest } = loaded;
        const agentInstances = Object.fromEntries(Object.entries({ ...legacyInstances, ...loaded.agentInstances }).map(([key, { schedule: _schedule, hookTarget: _target, ...row }]) => [key, { ...row, status: row.status ?? "active" }]));
        const driveFiles = Object.fromEntries(Object.entries(loaded.driveFiles ?? {}).map(([space, files]) => [space, Object.fromEntries(Object.entries(files).map(([path, row]) => [path, driveFileOf(row)]))]));
        const driveLog = Object.fromEntries(Object.entries(loaded.driveLog ?? {}).map(([space, log]) => [space, log.map(versionOf)]));
        // ⚠ 팀은 2026-11-20 에 걷었다. 팀 · 팀 템플릿의 표와 팀 공간(그 파일 · 버전 · 공유) · 팀 채널의 메시지 · 계획은 열 때 버리고, 다음 쓰기에서 파일에서도 사라진다.
        //   Postgres 는 마이그레이션(20261123001000)이 지운다
        const { gone, ...teamless } = withoutTeams(rest);
        // ⚠ 채널의 계획은 2026-11-23 에 프로젝트 보드로 옮겼다. 프로젝트의 계획 줄은 열 때 뿌리 작업으로 옮기고(Postgres 는 20261123002000), 다음 쓰기에서 파일에서 사라진다
        const tasks = withPlanTasks(planItems ?? {}, teamless.tasks ?? {}, teamless.channelMessages ?? []);
        // ⚠ 동의가 사람마다가 되기 전(2026-11-18)의 조직 하나의 줄(사람 칸이 없다)은 걷는다. Postgres 는 새 표(os.person_app_grant)에서 읽는다
        const appGrants = Object.fromEntries(Object.entries(loaded.appGrants ?? {}).flatMap(([key, row]) => (row.userId === undefined ? [] : [[key, { ...row, userId: row.userId, shareConversations: row.shareConversations ?? false }]])));
        // ⚠ API 키를 걷기 전(2026-11-18)의 커넥터는 키 인증을 든다. 로그인으로 읽고, 다음 쓰기에서 파일에 남는다
        const connectors = Object.fromEntries(Object.entries(loaded.connectors ?? {}).map(([key, row]) => [key, { ...row, auth: readConnectorAuth(row.auth) }]));
        // ⚠ 옛 API 키를 봉인한 금고의 줄(종류 token)은 2026-11-18 에 지웠다. 열 때 걷고, 다음 쓰기에서 파일에서도 사라진다
        const appCredentials = withoutRetiredKeys(loaded.appCredentials ?? {});

        // ⚠ 조직 앱 전(2026-11-16)에 적은 독립 스킬은 앱이 없다. 스킬마다 조직 앱 하나로 옮기고 끈 줄의 옛 이름을 바꾼다. 열 때마다 같고, 다음 쓰기에서 파일에 남는다
        const moved = withOrgApps({ appInstallations: loaded.appInstallations ?? {}, orgSkills: loaded.orgSkills ?? {}, turnedOff: loaded.turnedOff ?? {} });
        // ⚠ 앱과 연결이 사람마다가 되기 전(2026-11-18)의 조직 설치 줄과 사람 밖의 금고 줄은 걷는다. Postgres 는 마이그레이션(20261118003000)이 지운다
        const personOnly = withoutOrgScoped({ appInstallations: moved.appInstallations, appCredentials });

        // ⚠ 2026-11-18 전의 에이전트 정의에 남은 MCP 서버 · 커스텀 도구 · 스킬 · 도구 권한 칸은 읽을 때 버린다(`storedConfig`). 다음 저장부터 걷은 모양으로 적힌다
        const agents = Object.fromEntries(Object.entries(loaded.agents ?? {}).map(([key, row]) => [key, { ...row, config: storedConfig(row.config) }]));
        const versions = Object.fromEntries(Object.entries(loaded.versions ?? {}).map(([key, rows]) => [key, rows.map((row) => ({ ...row, config: storedConfig(row.config) }))]));
        // ⚠ 환경이 사람의 것이 되기 전(2026-11-19)의 주인 없는 환경(조직의 기본 환경)은 걷고 그 환경을 가리키던 칸을 비운다. Postgres 는 마이그레이션(20261119010000)이 한다
        const owned = withOwnedEnvironments({ environments: loaded.environments ?? {}, environmentSecrets: loaded.environmentSecrets ?? {}, agentInstances, sessions: teamless.sessions ?? {} });

        // ⚠ 정의와 고용한 에이전트가 사람의 것이 되기 전(2026-11-20)의 주인 없는 줄(하모니 밖)과 그것을 가리키는 줄, 프로젝트를 만든 사람이 아닌 사람이 고용한 에이전트의
        //   초대 줄과 그 트리거는 걷는다. Postgres 는 마이그레이션(20261121000000)이 한다
        const ownedAgents = withOwnedAgents({
            agents,
            versions,
            agentInstances: owned.agentInstances,
            sessions: owned.sessions,
            projects,
            invitees: teamless.invitees ?? {},
            projectTriggers: teamless.projectTriggers ?? {},
            triggerSecrets: teamless.triggerSecrets ?? {},
        });

        // ⚠ 뿌리 메시지(채널 스레드)의 끝남 · 작업 · 프로젝트 · 제목은 2026-12-09 부터 그 아래 세션이 든다. 열 때마다 비어 있는 칸만 채운다(Postgres 는 20261209001000)
        // ⚠ 뿌리 메시지의 번호(세션 · 작업의 `threadId`)와 끝남 표는 2026-12-09 에 걷었다(Postgres 는 20261209002000). 옮긴 뒤 버리고, 프로젝트를 채우지 못한 스레드 세션은 지운다
        const { threadClosures, ...kept } = teamless;
        const sessions = withSessionWork({ sessions: ownedAgents.sessions, channelMessages: teamless.channelMessages ?? [], threadClosures: threadClosures ?? {}, tasks });

        return memoryStore({ ...emptyLedger(), ...kept, tasks: withoutTaskThreads(tasks), driveFiles: withoutSpaces(driveFiles, gone), driveLog: withoutSpaces(driveLog, gone), appGrants, connectors, ...moved, ...personOnly, ...owned, ...ownedAgents, sessions }, {
            turnShelf: shelf,
            save: (state) =>
            {
                // ⚠ 다른 서버가 쓰는 중인 파일을 반쯤 읽지 않게 옆 파일에 다 쓴 뒤 이름을 바꾼다(같은 폴더의 rename 은 한 번에 일어난다)
                const draft = `${ledgerFile}.${process.pid}.tmp`;

                writeFileSync(draft, JSON.stringify(state));
                renameSync(draft, ledgerFile);
                seen = stamp(ledgerFile);
            },
            ...logs,
            appendEvent: (sessionId, entry) => appendFileSync(eventsFile(sessionId), `${JSON.stringify(entry)}\n`),
            readEvents: (sessionId) => (existsSync(eventsFile(sessionId))
                ? readFileSync(eventsFile(sessionId), "utf8").split("\n").filter((line) => line !== "").flatMap((line) =>
                {
                    const decoded = decodeEntry(line);

                    return Option.isSome(decoded) ? [decoded.value] : [];
                })
                : []),
            removeEvents: (sessionId) =>
            {
                rmSync(eventsFile(sessionId), { force: true });
                rmSync(transcriptsDir(sessionId), { recursive: true, force: true });
            },
            appendTranscript: (sessionId, key, entries) =>
            {
                mkdirSync(transcriptsDir(sessionId), { recursive: true });
                appendFileSync(transcriptFile(sessionId, key), entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
            },
            readTranscript: (sessionId, key) => (existsSync(transcriptFile(sessionId, key))
                ? readFileSync(transcriptFile(sessionId, key), "utf8").split("\n").filter((line) => line !== "").flatMap((line) =>
                {
                    try
                    {
                        const parsed: unknown = JSON.parse(line);

                        return isTranscriptEntry(parsed) ? [parsed] : [];
                    }
                    catch
                    {
                        // 쓰다 끊긴 줄은 버린다. SDK 는 빈 줄 없이 이어진 기록을 받는다
                        return [];
                    }
                })
                : undefined),
            hasTranscript: (sessionId) => existsSync(transcriptsDir(sessionId)) && readdirSync(transcriptsDir(sessionId)).some((name) => name.endsWith(".jsonl")),
        });
    };

    let store = open();

    /** 남이 상태 파일을 바꿨으면 다시 연다 */
    const current = (): Store & UpkeepStore =>
    {
        const now = stamp(ledgerFile);

        if (now !== seen)
        {
            store = open();
            seen = now;
        }

        return store;
    };

    const fresh = new Proxy(store, {
        get: (_target, key) =>
        {
            if (key === "kind")
            {
                return "file";
            }

            const target = current();
            const value: unknown = Reflect.get(target, key);

            return typeof value === "function" ? value.bind(target) : value;
        },
    });

    return fresh;
};
