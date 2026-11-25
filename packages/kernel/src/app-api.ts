import { randomUUID } from "node:crypto";

import { fitsMemory, isMemoryPath, MEMORY_FOLDER, validMemoryPath, type SessionRecord, type SpaceScope } from "@os-playground/agents";
import { appMemoryPath, judgeApi, readDriveWrite, readMemoryWrite, readNotice, readWake, validSpaceId, type AppApi, type AppManifest, type AppPermission } from "@os-playground/apps";

import { auditAppCall, grantedPermissions } from "./app-consent";
import { getApp } from "./apps";
import { type KernelConfig } from "./config";
import { listSpace, listSpaces, readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { verifyGrant } from "./grants";
import { postToInbox } from "./inbox";
import { scopeOf, spaceId } from "./system-tools/drive";
import { withSessionRunner } from "./runner";

/**
 * 앱에게 더 주는 서버 API(9단계). 앱이 7단계의 키(앱 하나 · 세션 하나의 토큰)로 호출하고, 서버가 호출할 때마다 판정한다.
 *
 * | 함수 | API | 무엇 |
 * |---|---|---|
 * | `appMemory` | `memory.list` · `memory.read` | 앱을 호출한 고용한 에이전트의 메모리(그 고용한 에이전트의 에이전트 공간 `memory/`) 목록, 파일 하나 |
 * | `appMemoryWrite` | `memory.write` | 그 메모리의 앱 폴더(`memory/apps/<앱>/`)에 쓰려 하면 403 이다. 에이전트 메모리는 정리기와 조직 소유자만 고친다(보안 리뷰 2026-11-06) |
 * | `appDriveSpaces` · `appDriveList` · `appDriveRead` | `drive.spaces` · `drive.list` · `drive.read` | 그 고용한 에이전트가 읽을 수 있는 공간, 공간의 파일, 파일 하나 |
 * | `appDriveWrite` | `drive.write` | 그 고용한 에이전트가 쓸 수 있는 공간에 새 버전을 쓴다. 버전의 쓴 이는 앱이다 |
 * | `appNotify` | `notify` | 조직의 받은편지함에 알림 하나를 올린다 |
 * | `appSchedule` | `schedule` | 그 고용한 에이전트를 정한 때에 한 번 실행한다. 때가 오면 시계(`tick`)가 웹훅 실행으로 실행한다 |
 *
 * ⚠ **판정의 턴은 앱 → 키 → 세션 → 동의 → 고용한 에이전트다.** 설치하지 않은 앱은 404, 그 앱 · 그 세션의 키가 아니면 401, 동의하지 않은
 *    권한은 403(그 권한의 이름을 든 해요체 글), 고용한 에이전트가 연 세션이 아니라 메모리 · 드라이브 · 재실행이 없으면 409 다.
 * ⚠ **동의는 호출할 때마다 DB 에서 다시 읽는다.** 사람이 거두면 이미 나간 키로 호출한 다음 요청부터 403 이다.
 * ⚠ **부름마다 앱이 한 일로 남긴다**(`auditAppCall`). 거절과 실패도 남긴다. 설치하지 않은 앱의 부름만 남기지 않는다(앱이 없다).
 * ⚠ 드라이브는 앱을 호출한 세션의 고용한 에이전트 자격으로 판정받는다(`drive.ts` 의 `app_actor`). 동의가 있어도 그 고용한 에이전트가 쓰지 못하는 공간에는 쓰지 못한다.
 * ⚠ **메모리도 드라이브다(2026-11-06).** 메모리는 그 고용한 에이전트의 에이전트 공간 `memory/` 이고 경로는 그 폴더 안의 상대 경로로 주고받는다(권한 이름은 그대로).
 *    읽고 쓰는 것은 드라이브 API 를 같은 앱의 자격으로 지나므로, 에이전트 공간이 지금 세션보다 넓은 대화(비공개 채널 · DM)에서는 쓰지 못한다. 앱은 승인
 *    카드를 세우지 못해 DM 에서도 묻지 않고 거절된다.
 * ⚠ 칸 이름은 밖의 개발자가 읽으므로 읽기 API 와 같이 snake_case 다.
 */
export interface AppCaller
{
    readonly appId: string;
    readonly sessionId: string;
    readonly token: string;
}

export type AppApiStatus = 400 | 401 | 403 | 404 | 409 | 413 | 503;

export type AppApiResult =
    | { readonly ok: true; readonly status: 200 | 201; readonly value: Readonly<Record<string, unknown>> }
    | { readonly ok: false; readonly status: AppApiStatus; readonly error: string; readonly permission?: AppPermission };

interface Granted
{
    readonly app: AppManifest;
    readonly session: SessionRecord;
}

const fail = (status: AppApiStatus, error: string, permission?: AppPermission): AppApiResult => ({ ok: false, status, error, ...(permission === undefined ? {} : { permission }) });

const ok = (value: Readonly<Record<string, unknown>>, status: 200 | 201 = 200): AppApiResult => ({ ok: true, status, value });

const NO_DEPLOYMENT = "고용한 에이전트가 연 세션에서만 쓸 수 있어요.";

/** 드라이브에 닿지 못해 쓰지 못했다. 쓴 것이 없으니 잠시 뒤 같은 부름을 다시 보내면 된다 */
const DRIVE_UNAVAILABLE = "드라이브에 연결하지 못해 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.";

/**
 * 에이전트 메모리는 정리기와 조직 소유자만 고친다(보안 리뷰 2026-11-06, 사람의 결정). 앱 폴더(`memory/apps/<앱>/`)도 메모리 파일이라 그 고용한 에이전트의 모든
 * 턴에 실리므로, 아무 채널에서 호출된 앱이 쓰면 다른 사람의 DM 턴에 지시를 심는 통로가 된다. 앱은 읽기만 한다(`memory.read`).
 */
export const AGENT_MEMORY_LOCKED = "에이전트 메모리는 정리기와 조직 소유자만 고쳐요. 앱은 읽기만 할 수 있어요.";

/**
 * 앱의 부름 하나. 앱 · 키 · 세션 · 동의를 차례로 판정하고, 지나면 `work` 를 호출한 뒤, 결과를 앱이 한 일로 남긴다.
 * `detail` 은 기록에 남길 자리(경로 · 공간)이고 내용은 싣지 않는다.
 */
const call = async (caller: AppCaller, api: AppApi, detail: Readonly<Record<string, string>>, work: (granted: Granted) => Promise<AppApiResult>, outer: KernelConfig, now: Date): Promise<AppApiResult> =>
{
    // ⚠ 앱은 그 세션의 실행 주체가 추가한 것이어야 한다(2026-11-18). 키를 받은 턴의 실행 주체로 읽는다
    const config = await withSessionRunner(caller.sessionId, outer);
    const app = await getApp(caller.appId, config);

    if (app === undefined)
    {
        return fail(404, "설치한 앱이 아니에요.");
    }

    const record = async (result: AppApiResult, session?: SessionRecord, permission?: AppPermission): Promise<AppApiResult> =>
    {
        await auditAppCall({
            appId: app.id,
            api,
            status: result.status,
            ...(permission === undefined ? {} : { permission }),
            ...(session === undefined ? {} : { sessionId: session.id }),
            ...(session?.instanceId === undefined ? {} : { deploymentId: session.instanceId }),
            ...(Object.keys(detail).length === 0 ? {} : { detail }),
        }, config, now);

        return result;
    };

    if (!verifyGrant(caller.token, app.id, caller.sessionId, config.tenantId, now))
    {
        return record(fail(401, "이 세션의 키가 아니에요. 앱이 받은 키로 다시 호출해 주세요."));
    }

    const session = await config.store.getSession(config.tenantId, caller.sessionId);

    if (session === undefined)
    {
        return record(fail(404, "세션을 찾지 못했어요."));
    }

    const verdict = judgeApi(await grantedPermissions(app, config), api);

    if (!verdict.ok)
    {
        return record(fail(403, verdict.reason, verdict.permission), session, verdict.permission);
    }

    return record(await work({ app, session }), session, verdict.permission);
};

const byApp = (caller: AppCaller): DriveCaller => ({ type: "app_actor", appId: caller.appId, sessionId: caller.sessionId });

/** 앱을 호출한 세션의 고용한 에이전트의 에이전트 공간. 고용한 에이전트가 연 세션이 아니면 `undefined` 다 */
const agentSpaceOf = (session: SessionRecord): SpaceScope | undefined => (session.instanceId === undefined ? undefined : { kind: "agent", instanceId: session.instanceId });

const inFolder = (path: string): string => `${MEMORY_FOLDER}/${path}`;

/** 메모리의 목록(`path` 가 없을 때)이나 파일 하나. 경로는 `memory/` 안의 상대 경로다 */
export const appMemory = async (caller: AppCaller, path: string | undefined, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
    call(caller, path === undefined ? "memory.list" : "memory.read", path === undefined ? {} : { path }, async ({ session }) =>
    {
        const space = agentSpaceOf(session);

        if (space === undefined)
        {
            return fail(409, NO_DEPLOYMENT);
        }

        if (path === undefined)
        {
            const entries = (await listSpace(space, byApp(caller), config)) ?? [];

            return ok({
                memories: entries
                    .filter((entry) => entry.shared === undefined && isMemoryPath(entry.path))
                    .map((entry) => ({
                        path: entry.path.slice(MEMORY_FOLDER.length + 1),
                        size: entry.size,
                        updated_at: entry.updatedAt,
                        ...(entry.meta?.name === undefined ? {} : { name: entry.meta.name }),
                        ...(entry.meta?.description === undefined ? {} : { description: entry.meta.description }),
                    })),
            });
        }

        const found = validMemoryPath(path) ? await readDriveFile(space, inFolder(path), byApp(caller), config) : undefined;

        return found === undefined || found.content === null ? fail(404, "그 메모리가 없어요.") : ok({ path, content: found.content, updated_at: found.updatedAt });
    }, config, now);

/** 메모리의 앱 폴더에 쓰거나(`content`) 삭제한다(`null`). 경로는 앱 폴더 안의 상대 경로다 */
export const appMemoryWrite = async (caller: AppCaller, body: unknown, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
{
    const read = readMemoryWrite(body);
    const path = read.ok ? appMemoryPath(caller.appId, read.value.path) : undefined;

    return call(caller, "memory.write", path === undefined ? {} : { path }, async ({ session }) =>
    {
        if (!read.ok)
        {
            return fail(400, read.reason);
        }

        if (path === undefined || !validMemoryPath(path))
        {
            return fail(400, "메모리 경로는 앱 폴더 안의 상대 경로로 적어 주세요. 예: preferences.md");
        }

        if (read.value.content !== null && !fitsMemory(read.value.content))
        {
            return fail(413, "메모리 파일은 100KB까지 쓸 수 있어요.");
        }

        const space = agentSpaceOf(session);

        if (space === undefined)
        {
            return fail(409, NO_DEPLOYMENT);
        }

        const written = await writeDriveFile(space, { path: inFolder(path), content: read.value.content }, byApp(caller), config, now);

        switch (written?.kind)
        {
            case "written":
                return ok({ path, operation: written.version.operation, version_id: written.version.id });
            case "unchanged":
                return ok({ path, unchanged: true });
            case "denied":
                return fail(403, AGENT_MEMORY_LOCKED);
            case undefined:
                return read.value.content === null ? ok({ path, unchanged: true }) : fail(409, NO_DEPLOYMENT);
            case "unavailable":
                return fail(503, DRIVE_UNAVAILABLE);
            case "conflict":
            case "invalid":
                return fail(400, "메모리 경로는 앱 폴더 안의 상대 경로로 적어 주세요. 예: preferences.md");
        }
    }, config, now);
};


/** 앱을 호출한 고용한 에이전트가 읽을 수 있는 공간. 공간마다 글 번호 · 이름 · 쓸 수 있는지를 준다 */
export const appDriveSpaces = async (caller: AppCaller, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
    call(caller, "drive.spaces", {}, async () =>
    {
        const spaces = await listSpaces(byApp(caller), config);

        return spaces === undefined ? fail(409, NO_DEPLOYMENT) : ok({ spaces: spaces.map((space) => ({ space: spaceId(space.scope), name: space.name, writable: space.writable })) });
    }, config, now);

/** 공간의 지금 파일. 내용은 싣지 않는다 */
export const appDriveList = async (caller: AppCaller, space: string, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
    call(caller, "drive.list", { space }, async () =>
    {
        if (!validSpaceId(space))
        {
            return fail(400, "공간은 org · project:<번호> 가운데 하나로 적어 주세요.");
        }

        const files = await listSpace(scopeOf(space), byApp(caller), config);

        return files === undefined
            ? fail(404, "그 공간을 찾지 못했어요.")
            : ok({
                space,
                // ⚠ 공유받은 파일은 주인 공간의 번호(`shared.space`)로 읽는다. 앱에는 공유하는 길을 두지 않는다(사람만 공유한다)
                files: files.map((file) => ({
                    path: file.path,
                    version: file.version,
                    size: file.size,
                    media_type: file.mediaType,
                    updated_at: file.updatedAt,
                    ...(file.shared === undefined ? {} : { shared: { space: spaceId(file.shared.owner), name: file.shared.name, access: file.shared.access } }),
                })),
            });
    }, config, now);

export const appDriveRead = async (caller: AppCaller, space: string, path: string, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
    call(caller, "drive.read", { space, path }, async () =>
    {
        if (!validSpaceId(space))
        {
            return fail(400, "공간은 org · project:<번호> 가운데 하나로 적어 주세요.");
        }

        const file = await readDriveFile(scopeOf(space), path, byApp(caller), config);

        // ⚠ 글이 아닌 파일(그림 · PDF)과 1MB 를 넘는 글은 내용 없이(`content: null`) 형식과 크기만 준다
        return file === undefined
            ? fail(404, "그 파일을 찾지 못했어요.")
            : ok({ space, path: file.path, version: file.version, content: file.content, media_type: file.mediaType, size: file.size, updated_at: file.updatedAt });
    }, config, now);

/** 새 버전을 쓴다. 기준 버전을 주면 그 사이 남이 고친 파일은 덮지 않고 409 다 */
export const appDriveWrite = async (caller: AppCaller, body: unknown, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
{
    const read = readDriveWrite(body);

    return call(caller, "drive.write", read.ok ? { space: read.value.space, path: read.value.path } : {}, async () =>
    {
        if (!read.ok)
        {
            return fail(400, read.reason);
        }

        const { space, path, content, baseVersion } = read.value;
        const written = await writeDriveFile(scopeOf(space), { path, content, ...(baseVersion === undefined ? {} : { baseVersion }) }, byApp(caller), config, now);

        switch (written?.kind)
        {
            case undefined:
                return fail(404, "그 공간을 찾지 못했어요.");
            case "denied":
                return fail(403, "이 공간에는 쓸 수 없어요. 앱을 호출한 에이전트가 쓸 수 있는 공간을 선택해 주세요.");
            case "invalid":
                return fail(400, written.reason ?? "경로는 공간 안의 상대 경로로, 내용은 4MB 안으로 보내 주세요.");
            case "conflict":
                return fail(409, "그 사이 다른 쪽이 파일을 고쳤어요. 지금 버전을 다시 읽고 써 주세요.");
            case "unavailable":
                return fail(503, DRIVE_UNAVAILABLE);
            case "unchanged":
                return ok({ space, path, unchanged: true });
            case "written":
                return ok({ space, path, version: written.version.version, operation: written.version.operation });
        }
    }, config, now);
};

/** 조직의 받은편지함에 알림 하나를 올린다 */
export const appNotify = async (caller: AppCaller, body: unknown, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
    call(caller, "notify", {}, async ({ app, session }) =>
    {
        const read = readNotice(body);

        if (!read.ok)
        {
            return fail(400, read.reason);
        }

        const posted = await postToInbox(read.value, {
            type: "app_actor",
            appId: app.id,
            appName: app.name,
            sessionId: session.id,
            ...(session.instanceId === undefined ? {} : { deploymentId: session.instanceId }),
        }, config, now);

        return posted.ok ? ok({ id: posted.notification.id }, 201) : fail(400, posted.reason);
    }, config, now);

/** 앱을 호출한 고용한 에이전트를 정한 때에 한 번 실행한다. 앱의 메모는 실행한 세션에 파일로 붙는다 */
export const appSchedule = async (caller: AppCaller, body: unknown, config: KernelConfig, now: Date = new Date()): Promise<AppApiResult> =>
    call(caller, "schedule", {}, async ({ app, session }) =>
    {
        if (session.instanceId === undefined)
        {
            return fail(409, NO_DEPLOYMENT);
        }

        const read = readWake(body, now);

        if (!read.ok)
        {
            return fail(400, read.reason);
        }

        const wake = await config.store.scheduleAppWake(config.tenantId, {
            id: randomUUID(),
            appId: app.id,
            appName: app.name,
            deploymentId: session.instanceId,
            sessionId: session.id,
            at: read.value.at,
            ...(read.value.note === undefined ? {} : { note: read.value.note }),
            createdAt: now.toISOString(),
        });

        return wake === undefined ? fail(409, NO_DEPLOYMENT) : ok({ id: wake.id, at: wake.at }, 201);
    }, config, now);
