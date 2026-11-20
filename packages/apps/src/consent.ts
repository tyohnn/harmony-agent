import { PERMISSIONS, type AppManifest, type AppPermission } from "./manifest";

/**
 * 설치할 때의 동의와, 어느 권한이 어느 API 를 허용하는지(9단계 「앱에게 더 주기」).
 *
 * ⚠ **매니페스트의 `permissions` 는 앱이 청하는 것이다.** 앱이 실제로 갖는 것은 사람이 설치할 때 켠 것이고, 동의 기록은 (조직, 사람, 앱)마다
 *    하나다(`AppGrant`, 2026-11-18). 그 사람은 앱을 추가하고 연결하는 실행 주체이고, 다른 사람의 동의는 그 사람의 턴에 쓰이지 않는다. 앱이 가진 권한은 「청한 것 ∩ 동의한 것」이라 매니페스트가 새 권한을 청해도 다시 동의받기 전에는 갖지 않는다.
 * ⚠ **판정은 호출할 때마다 지금의 동의 기록으로 다시 한다.** 키(7단계의 세션 토큰)에는 권한을 싣지 않는다. 그래서 사람이 동의를
 *    거두면 이미 나간 키로 호출한 다음 요청부터 거절된다.
 * ⚠ **동의 기록이 없는 앱은 7 · 8단계에 이미 허용하던 `conversation.read` · `agent.wake` 만 갖는다.** 그 단계의 설치는 매니페스트의
 *    권한에 동의한 것으로 보았고, 그 앱들이 고치지 않고 실행되게 하려는 것이다. 9단계에 생긴 권한(메모리 쓰기 · 드라이브 · 알림 · 다시
 *    실행하기)과 이제야 무언가를 허용하는 `memory.read` 는 동의해야 갖는다.
 * ⚠ 권한의 이름과 설명은 사람이 동의 화면에서 읽는 글이라 해요체다. 거절의 글도 여기서 지어 서버의 API 가 그대로 답한다.
 */
export interface AppGrant
{
    readonly tenantId: string;
    /** 동의한 사람(2026-11-18). 그 사람이 실행 주체인 턴과 부름만 이 동의를 쓴다 */
    readonly userId: string;
    readonly appId: string;
    readonly permissions: ReadonlyArray<AppPermission>;
    /**
     * 개발자에게 대화 공유(7d-3). 켜면 스토어의 앱을 만든 개발자가 콘솔에서 이 조직의 대화를 가명으로, 앱의 `conversation.read` 범위 안에서 본다.
     * 기본은 꺼짐이다. 앱이 실행 중에 읽는 것과는 따로 묻는다.
     */
    readonly shareConversations: boolean;
    /** 처음 동의한 때. 동의를 고쳐도 바뀌지 않는다 */
    readonly grantedAt: string;
    readonly updatedAt: string;
}

/**
 * 동의를 적거나 고칠 때 받는 칸. 같은 앱의 기록이 있으면 처음 동의한 때는 두고 권한만 바꾼다.
 * 대화 공유를 주지 않으면 지난 값을 두고, 처음 적는 동의면 꺼짐이다.
 */
export interface NewAppGrant
{
    /** 동의하는 사람. 그 조직의 사람이어야 한다 */
    readonly userId: string;
    readonly appId: string;
    readonly permissions: ReadonlyArray<AppPermission>;
    readonly shareConversations?: boolean;
    readonly now: string;
}

const LEGACY: ReadonlyArray<AppPermission> = ["conversation.read", "agent.wake"];

const unique = <T>(items: ReadonlyArray<T>): ReadonlyArray<T> => items.filter((item, index) => items.indexOf(item) === index);

/** 앱이 지금 가진 권한. 청한 턴을 따른다. 동의 기록이 없으면 7 · 8단계에 허용하던 것만 남긴다 */
export const effectivePermissions = (requested: ReadonlyArray<AppPermission>, grant: Pick<AppGrant, "permissions"> | undefined): ReadonlyArray<AppPermission> =>
    unique(requested).filter((permission) => (grant === undefined ? LEGACY : grant.permissions).includes(permission));

/** 매니페스트의 권한을 지금 가진 권한으로 바꾼 앱. 읽기 범위(`conversationFor`)와 실행하기 판정이 이 값을 받는다 */
export const grantedApp = <T extends Pick<AppManifest, "permissions">>(app: T, grant: Pick<AppGrant, "permissions"> | undefined): T =>
    ({ ...app, permissions: effectivePermissions(app.permissions, grant) });

const isPermission = (value: string): value is AppPermission => PERMISSIONS.some((permission) => permission === value);

/** 사람이 동의 화면에서 켠 권한. 청하지 않았거나 모르는 이름은 버리고 청한 차례로 겹치지 않게 남긴다 */
export const chosenPermissions = (requested: ReadonlyArray<AppPermission>, chosen: ReadonlyArray<string>): ReadonlyArray<AppPermission> =>
{
    const picked = chosen.filter(isPermission);

    return unique(requested).filter((permission) => picked.includes(permission));
};

/** 권한마다 동의 화면에 서는 이름과 한 줄 설명 */
export const PERMISSION_COPY: Readonly<Record<AppPermission, { readonly title: string; readonly description: string }>> = {
    "conversation.read": { title: "대화 읽기", description: "이 앱의 도구를 호출한 턴의 메시지와 답을 읽어요." },
    "memory.read": { title: "메모리 읽기", description: "앱을 호출한 에이전트가 기억하는 것을 읽어요." },
    "memory.write": { title: "메모리 쓰기", description: "앱을 호출한 에이전트의 메모리에 메모를 남기려 해요. 에이전트 메모리는 정리기와 조직 소유자만 고쳐서 지금은 쓰지 못해요." },
    "drive.read": { title: "드라이브 읽기", description: "앱을 호출한 에이전트가 볼 수 있는 드라이브 파일을 읽어요." },
    "drive.write": { title: "드라이브 쓰기", description: "앱을 호출한 에이전트가 쓸 수 있는 드라이브 공간에 파일을 저장해요." },
    notify: { title: "알림 보내기", description: "조직 사람들의 받은편지함에 알림을 보내요." },
    schedule: { title: "재실행", description: "앱을 호출한 에이전트를 정한 때에 한 번 실행해요." },
    "agent.wake": { title: "에이전트 실행", description: "앱에서 일이 생기면 선택한 에이전트를 실행해요." },
    "drive.open": { title: "드라이브 링크 열기", description: "드라이브의 링크와 파일을 이 앱의 화면으로 열어요." },
};

export type ConsentMode = "install" | "manage";

export interface ConsentItem
{
    readonly permission: AppPermission;
    readonly title: string;
    readonly description: string;
    /** 켜 둔 채로 서는가. 설치할 때는 청한 것이 모두 켜져 있고, 설치한 앱은 지금 가진 것만 켜져 있다 */
    readonly granted: boolean;
}

/**
 * 동의 화면의 줄. 청한 권한마다 하나다.
 *
 * ⚠ `drive.open` 의 줄은 그 앱이 여는 주소의 패턴을 함께 적는다(보안 리뷰 2026-11-06). 사람이 무엇에 동의하는지 보이지 않으면 넓은 패턴이 그대로 지나간다.
 */
export const consentItems = (manifest: Pick<AppManifest, "permissions" | "opens">, grant: Pick<AppGrant, "permissions"> | undefined, mode: ConsentMode): ReadonlyArray<ConsentItem> =>
{
    const granted = mode === "install" ? manifest.permissions : (grant?.permissions ?? []);
    const patterns = unique(manifest.opens?.flatMap((rule) => rule.urls ?? []) ?? []);
    const types = unique(manifest.opens?.flatMap((rule) => rule.mediaTypes ?? []) ?? []);

    return unique(manifest.permissions).map((permission) =>
    {
        const copy = PERMISSION_COPY[permission];
        const urlNote = permission === "drive.open" && patterns.length > 0 ? ` 이런 주소를 열어요: ${patterns.join(", ")}${types.length > 0 ? "." : ""}` : "";
        // ⚠ 파일을 열면 앱 서버가 그 파일의 5분짜리 다운로드 주소를 받는다. 사람이 무엇에 동의하는지 글에 적는다
        const typeNote = permission === "drive.open" && types.length > 0 ? ` 이런 형식의 파일을 열어요: ${types.join(", ")}. 파일을 열면 앱이 5분 동안 받을 수 있는 다운로드 주소를 받고, 앱 서버에 파일의 사본이 남을 수 있어요.` : "";
        const description = `${copy.description}${urlNote}${typeNote}`;

        return { permission, title: copy.title, description, granted: granted.includes(permission) };
    });
};

/**
 * 앱이 호출하는 서버의 API(`/api/apps/<앱>/sessions/<세션>/…`). 모두 7단계의 키로 호출하고 그 앱의 동의로 판정한다.
 *
 * | API | 허용하는 권한 | 무엇 |
 * |---|---|---|
 * | `memory.list` · `memory.read` | `memory.read` | 앱을 호출한 고용한 에이전트의 메모리 목록과 파일 하나 |
 * | `memory.write` | `memory.write` | 그 메모리의 앱 폴더(`apps/<앱>/`)에 쓰거나 삭제한다 |
 * | `drive.spaces` · `drive.list` · `drive.read` | `drive.read` | 그 고용한 에이전트가 읽을 수 있는 공간, 공간의 파일, 파일 하나 |
 * | `drive.write` | `drive.write` | 그 고용한 에이전트가 쓸 수 있는 공간에 새 버전을 쓴다 |
 * | `notify` | `notify` | 조직 사람들의 받은편지함에 알림 하나 |
 * | `schedule` | `schedule` | 그 고용한 에이전트를 정한 때에 한 번 실행한다 |
 */
export const APP_APIS = ["memory.list", "memory.read", "memory.write", "drive.spaces", "drive.list", "drive.read", "drive.write", "notify", "schedule"] as const;

export type AppApi = typeof APP_APIS[number];

const NEEDS: Readonly<Record<AppApi, AppPermission>> = {
    "memory.list": "memory.read",
    "memory.read": "memory.read",
    "memory.write": "memory.write",
    "drive.spaces": "drive.read",
    "drive.list": "drive.read",
    "drive.read": "drive.read",
    "drive.write": "drive.write",
    notify: "notify",
    schedule: "schedule",
};

export const permissionFor = (api: AppApi): AppPermission => NEEDS[api];

/** 거절할 때 답하는 글 */
export const deniedReason = (permission: AppPermission): string => `이 앱에는 「${PERMISSION_COPY[permission].title}」 권한이 없어요. 앱의 권한에서 허용해 주세요.`;

export type ApiVerdict =
    | { readonly ok: true; readonly permission: AppPermission }
    | { readonly ok: false; readonly permission: AppPermission; readonly reason: string };

/** 앱이 지금 가진 권한으로 API 하나를 호출할 수 있는가 */
export const judgeApi = (granted: ReadonlyArray<AppPermission>, api: AppApi): ApiVerdict =>
{
    const permission = permissionFor(api);

    return granted.includes(permission) ? { ok: true, permission } : { ok: false, permission, reason: deniedReason(permission) };
};
