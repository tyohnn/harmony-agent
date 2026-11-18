import { Option, Schema } from "effect";

/**
 * 앱이 호출하는 서버 API 의 요청과 그 규칙(9단계). 판정은 `consent.ts`, 서버의 일은 커널(`packages/kernel/src/app-api.ts`)이 한다.
 *
 * ⚠ **앱은 배포된 에이전트의 메모리 가운데 제 폴더(`apps/<앱>/`)에만 쓴다.** 읽기는 저장소 전체다. 클로드 코드는 세션을 열 때 메모리 뿌리의
 *    `MEMORY.md` 를 스스로 읽으므로, 앱이 그 파일을 고칠 수 있으면 앱이 쓴 글이 에이전트의 지시로 읽힌다.
 * ⚠ **다시 실행할 때 앱이 남긴 메모는 말이 아니라 파일이다.** 8b 의 앱 이벤트와 같은 이유이다. 앱의 메모는 자료이지 사람의 지시가
 *    아니라서, 실행한 세션의 말은 배포된 에이전트의 초기 메시지가 정한다.
 * ⚠ 재실행는 30일 안의 한 번이다. 반복은 배포된 에이전트의 일정(8단계)이 맡는다.
 */
export const APP_MEMORY_DIR = "apps";

/** 앱이 준 상대 경로를 메모리 저장소의 경로로 옮긴다. 비었거나 `/` 로 시작하면 `undefined` 다. `..` 은 메모리의 경로 규칙이 막는다 */
export const appMemoryPath = (appId: string, path: string): string | undefined =>
    path === "" || path.startsWith("/") ? undefined : `${APP_MEMORY_DIR}/${appId}/${path}`;

export type Read<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: string };

const MemoryWrite = Schema.Struct({ path: Schema.String, content: Schema.NullOr(Schema.String) });

export type MemoryWrite = typeof MemoryWrite.Type;

export const readMemoryWrite = (input: unknown): Read<MemoryWrite> =>
{
    const decoded = Schema.decodeUnknownOption(MemoryWrite)(input);

    return Option.isSome(decoded) ? { ok: true, value: decoded.value } : { ok: false, reason: "쓸 것은 경로와 내용(삭제하려면 null)으로 보내 주세요." };
};

const SPACE = /^(org|team:[^\s:]+|project:[^\s:]+)$/;

/** 드라이브 공간의 글(`org` · `team:<번호>` · `project:<번호>`)인가. 시스템 도구와 같은 꼴이다 */
export const validSpaceId = (space: string): boolean => SPACE.test(space);

const DriveWrite = Schema.Struct({
    space: Schema.String.check(Schema.isPattern(SPACE)),
    path: Schema.String,
    content: Schema.NullOr(Schema.String),
    baseVersion: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
});

export type DriveWrite = typeof DriveWrite.Type;

export const readDriveWrite = (input: unknown): Read<DriveWrite> =>
{
    const decoded = Schema.decodeUnknownOption(DriveWrite)(input);

    return Option.isSome(decoded) ? { ok: true, value: decoded.value } : { ok: false, reason: "쓸 것은 공간 · 경로 · 내용으로 보내 주세요." };
};

export const NOTICE_TITLE_LIMIT = 80;

export const NOTICE_BODY_LIMIT = 1000;

const NoticeRequest = Schema.Struct({ title: Schema.String, body: Schema.optionalKey(Schema.String) });

export interface NoticeInput
{
    readonly title: string;
    readonly body?: string;
}

export const readNotice = (input: unknown): Read<NoticeInput> =>
{
    const decoded = Schema.decodeUnknownOption(NoticeRequest)(input);
    const title = Option.isSome(decoded) ? decoded.value.title.trim() : "";
    const body = Option.isSome(decoded) ? decoded.value.body?.trim() : undefined;

    if (title === "" || title.length > NOTICE_TITLE_LIMIT)
    {
        return { ok: false, reason: "알림의 제목을 80자 안으로 적어 주세요." };
    }

    if (body !== undefined && body.length > NOTICE_BODY_LIMIT)
    {
        return { ok: false, reason: "알림의 본문은 1000자까지 적을 수 있어요." };
    }

    return { ok: true, value: { title, ...(body === undefined || body === "" ? {} : { body }) } };
};

export const WAKE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export const WAKE_NOTE_LIMIT = 2000;

const WakeRequest = Schema.Struct({ at: Schema.String, note: Schema.optionalKey(Schema.String) });

export interface WakeInput
{
    /** ISO 8601. 받은 그대로 두지 않고 `toISOString()` 으로 고쳐 둔다 */
    readonly at: string;
    readonly note?: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export const readWake = (input: unknown, now: Date): Read<WakeInput> =>
{
    const decoded = Schema.decodeUnknownOption(WakeRequest)(input);
    const at = Option.isSome(decoded) && ISO.test(decoded.value.at) ? new Date(decoded.value.at) : undefined;

    if (Option.isNone(decoded) || at === undefined || Number.isNaN(at.getTime()))
    {
        return { ok: false, reason: "실행할 때를 2026-11-06T09:00:00Z 처럼 적어 주세요." };
    }

    if (at.getTime() <= now.getTime())
    {
        return { ok: false, reason: "실행할 때는 지금보다 뒤여야 해요." };
    }

    if (at.getTime() - now.getTime() > WAKE_WINDOW_MS)
    {
        return { ok: false, reason: "실행할 때는 30일 안이어야 해요." };
    }

    const note = decoded.value.note?.trim();

    if (note !== undefined && note.length > WAKE_NOTE_LIMIT)
    {
        return { ok: false, reason: "메모는 2000자까지 적을 수 있어요." };
    }

    return { ok: true, value: { at: at.toISOString(), ...(note === undefined || note === "" ? {} : { note }) } };
};

/** 실행 기록에 남기는 「무엇이 실행했나」. 앱이 청한 재실행다. 앱을 삭제한 뒤에도 읽히도록 앱의 이름을 함께 둔다 */
export interface AppScheduleSource
{
    readonly type: "app_schedule";
    readonly appId: string;
    readonly appName: string;
    readonly wakeId: string;
}

/** `pending` 은 아직 때가 오지 않았다. 때가 오면 배포된 에이전트를 실행했는지(`fired`), 배포된 에이전트가 멈췄거나 없어 건너뛰었는지(`skipped`) 남긴다 */
export type AppWakeStatus = "pending" | "fired" | "skipped";

/** 앱이 청한 재실행 한 번. Store 포트(`@os-playground/agents` 의 `Store`)가 이 모양을 둔다 */
export interface AppWake
{
    readonly id: string;
    readonly tenantId: string;
    readonly appId: string;
    readonly appName: string;
    readonly deploymentId: string;
    /** 청한 세션. 그 세션을 삭제해도 재실행는 남는다 */
    readonly sessionId?: string;
    readonly at: string;
    readonly note?: string;
    readonly status: AppWakeStatus;
    /** 실행했으면 그 실행 */
    readonly runId?: string;
    readonly createdAt: string;
    readonly settledAt?: string;
}

export type NewAppWake = Omit<AppWake, "tenantId" | "status" | "runId" | "settledAt">;

export interface AppWakeEvent
{
    /** 실행의 이벤트 번호. 같은 재실행는 실행하는 쪽이 둘이어도 실행 하나만 잡힌다 */
    readonly eventId: string;
    readonly text: string;
    /** 붙이는 파일(`app-schedule.json`)의 내용 */
    readonly body: string;
    readonly source: AppScheduleSource;
}

/** 때가 온 재실행를 실행하기의 이벤트로 옮긴다. 말은 초기 메시지이고, 앱의 메모는 파일로 붙는다 */
export const appWakeEvent = (wake: Pick<AppWake, "id" | "appId" | "appName" | "at" | "note">, deployment: { readonly initialMessage?: string }): AppWakeEvent =>
{
    const initial = deployment.initialMessage?.trim() ?? "";

    return {
        eventId: `app-schedule/${wake.id}`,
        text: initial === "" ? `${wake.appName} 앱이 이때 다시 실행해 달라고 했어요. 붙인 파일을 읽고 무엇을 할지 정해 주세요.` : initial,
        body: JSON.stringify({ app: wake.appName, at: wake.at, ...(wake.note === undefined ? {} : { note: wake.note }) }),
        source: { type: "app_schedule", appId: wake.appId, appName: wake.appName, wakeId: wake.id },
    };
};
