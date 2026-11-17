import { Option, Schema } from "effect";

import { OpenRule, validMediaPattern, validOpenPattern } from "./link";

/**
 * 앱 매니페스트. 앱은 MCP 서버 하나(도구와 화면 프레임)와 웹훅 구독과 권한으로 선다(7단계 App SDK v0).
 *
 * ⚠ **MCP 서버는 ChatGPT 와 Claude 에 붙이던 것을 그대로 쓴다.** 도구의 `_meta.ui.resourceUri`(MCP Apps)나
 *    `openai/outputTemplate`(ChatGPT)이 화면 프레임을 가리키면 그 화면이 세션 안에 선다. 여기서 더 적는 것은 우리가 주는 둘이다.
 *    - 웹훅(`webhook`): DB 에 이벤트가 덧붙을 때 종류와 번호만 실어 보낸다. 내용은 앱이 읽기 API 로 가져간다(`webhooks.ts`).
 *    - 권한(`permissions`): 읽기 API 가 돌려주는 범위와 화면이 할 수 있는 일을 정한다.
 * ⚠ **훅은 앱에 보내지 않는다.** 훅은 커널 안의 동기 제어(승인 · 녹화)에만 쓴다. 앱이 필요한 것은 DB 에 쌓인 대화다.
 * ⚠ 앱 번호는 클로드 코드의 도구 이름(`mcp__<번호>__<도구>`)에 그대로 들어간다. 그래서 소문자 · 숫자 · 하이픈만 받는다.
 */
export const WEBHOOK_EVENTS = ["session.started", "session.turn_finished", "app.tool_called", "session.ended"] as const;

export const WebhookEvent = Schema.Literals(WEBHOOK_EVENTS);

export type WebhookEvent = typeof WebhookEvent.Type;

/**
 * 앱이 받는 권한.
 *
 * | 권한 | 허용하는 것 |
 * |---|---|
 * | `conversation.read` | 읽기 API 가 그 앱의 도구가 호출된 턴의 사람 말과 답까지 돌려준다. 없으면 그 앱의 도구 호출과 답만 돌려준다 |
 * | `memory.read` | 앱을 호출한 배포의 메모리를 읽는다(9단계) |
 * | `memory.write` | 앱을 호출한 배포의 메모리 가운데 그 앱의 폴더(`apps/<앱>/`)에 쓴다. 버전의 쓴 이는 앱이다(9단계) |
 * | `drive.read` | 앱을 호출한 배포가 읽을 수 있는 드라이브 공간을 읽는다(9단계) |
 * | `drive.write` | 앱을 호출한 배포가 쓸 수 있는 공간에 새 버전을 쓴다. 버전의 쓴 이는 앱이다(9단계) |
 * | `notify` | 조직 사람들의 받은편지함에 알림을 올린다(9단계) |
 * | `schedule` | 앱을 호출한 배포를 정한 때에 한 번 실행한다(9단계) |
 * | `agent.wake` | 앱의 MCP Events 로 배포를 실행한다(8b). 사람이 배포마다 받을 이벤트를 선택해 구독해야 실행하고, 없으면 구독하지 못한다 |
 * | `drive.open` | 드라이브의 링크 가운데 매니페스트의 `opens` 에 맞는 것을 그 앱의 화면으로 연다(2026-11-06). 앱 API 가 아니라 창이 여는 일이다 |
 *
 * ⚠ **매니페스트의 권한은 청하는 것이고, 앱이 갖는 것은 사람이 설치할 때 동의한 것이다**(`consent.ts`). 어느 권한이 어느 API 를
 *    허용하는지도 그 파일이 정한다.
 *
 * ⚠ **화면이 말을 보내는 일(`ui/message` · `sendFollowUpMessage`)과 다음 턴의 문맥을 붙이는 일(`ui/update-model-context`)은
 *    권한이 아니다.** Claude 와 ChatGPT 가 모든 화면에 허용하므로 여기서도 묻지 않는다. 사람이 동의해야 하는 것은 쌓인 대화를
 *    읽는 일, 배포의 메모리와 드라이브를 읽고 쓰는 일, 사람에게 알리는 일, 그리고 사람이 호출하지 않았는데 배포의 세션을 여는 일이다.
 * ⚠ 예전 권한 이름(`message.send` · `context.add`)을 적은 매니페스트도 읽는다. 그 이름은 걸러 버린다(`RETIRED`).
 */
export const PERMISSIONS = ["conversation.read", "memory.read", "memory.write", "drive.read", "drive.write", "notify", "schedule", "agent.wake", "drive.open"] as const;

const RETIRED: ReadonlyArray<string> = ["message.send", "context.add"];

export const AppPermission = Schema.Literals(PERMISSIONS);

export type AppPermission = typeof AppPermission.Type;

export const AppManifest = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    /** MCP 서버(streamable HTTP)의 주소 */
    server: Schema.Struct({ url: Schema.String }),
    webhook: Schema.optionalKey(Schema.Struct({ url: Schema.String, events: Schema.Array(WebhookEvent) })),
    permissions: Schema.Array(AppPermission),
    /**
     * 서버가 OAuth 로 지켜질 때 인가 서버에 미리 등록해 받은 클라이언트 번호(7b-2). 없으면 CIMD 나 동적 등록으로 번호를 얻는다.
     * 비밀은 받지 않는다. 우리 창은 공개 클라이언트다.
     */
    oauth: Schema.optionalKey(Schema.Struct({ clientId: Schema.String })),
    /**
     * 에이전트의 계정을 받는다(`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`). 적으면 조직 소유자가 「내 연결」로 맺은
     * 자기 토큰(이 `scope` 를 담은)을 처음 접근 토큰으로 실어 배포를 앱의 등록 끝점에 등록하고(RFC 7591), 배포는 그 뒤 사람 없이 우리 키로 서명한
     * 증서로 토큰을 받는다(MCP OAuth Client Credentials 확장). 권한은 앱이 제 화면에서 정하고, `manageUrl` 은 그 화면이다(창이 링크로 건다).
     */
    agents: Schema.optionalKey(Schema.Struct({ scope: Schema.String, manageUrl: Schema.optionalKey(Schema.String) })),
    /**
     * 열 수 있는 링크(2026-11-06). 드라이브의 링크 주소가 패턴에 맞으면 그 도구를 `{ url }` 로 호출해 화면을 세운다. 패턴의 문법은 `link.ts` 이고,
     * 여는 일은 사람이 `drive.open` 에 동의해야 한다.
     */
    opens: Schema.optionalKey(Schema.Array(OpenRule)),
});

export type AppManifest = typeof AppManifest.Type;

/**
 * 설치 표에 두는 매니페스트(2026-11-16). 서버가 없어도 된다. 조직 앱(`@os-playground/agents` 의 `org-app.ts`)은 커넥터를 잇기 전에는 MCP 서버가 없다.
 *
 * ⚠ **MCP 의 길(연결 · 금고 · 도구 · 화면)은 `AppManifest` 만 받는다.** 설치한 줄을 읽을 때 `decodeManifest` 를 지나야 `AppManifest` 가 되고,
 *    서버가 없는 줄은 그 길에 서지 않는다. 붙여 넣은 매니페스트와 스토어의 버전도 늘 서버가 있어야 한다.
 */
export const StoredManifest = Schema.Struct({ ...AppManifest.fields, server: Schema.optionalKey(AppManifest.fields.server) });

export type StoredManifest = typeof StoredManifest.Type;

export type ManifestResult =
    | { readonly ok: true; readonly manifest: AppManifest }
    | { readonly ok: false; readonly reason: string };

const ID = /^[a-z][a-z0-9-]{1,39}$/;

/**
 * 앱 번호로 쓰지 못하는 이름(2026-11-17). 창의 `/apps/<이름>` 에 따로 선 주소들이다. 스토어 앱의 상세가 `/apps/<앱 번호>` 라서
 * 이 이름의 앱이 게시되면 그 상세를 열 수 없다.
 *
 * ⚠ 창(`apps/shell/src/app/(app)/apps/`)에 정적 경로를 더하면 이 목록에도 더한다. 창의 `reservedAppIds.test.ts` 가 폴더와 견준다.
 * ⚠ 옛 주소로 남은 이름(`connections`)도 리디렉션이 가로채므로 둔다.
 */
export const RESERVED_APP_IDS: ReadonlyArray<string> = ["connections", "connectors", "defaults", "installed", "mine", "open", "org", "review", "skills", "store"];

/** 앱 번호로 쓸 수 있는가. 영문 소문자로 시작하고 소문자 · 숫자 · 하이픈만 쓰며 하이픈을 겹쳐 쓰지 않고, 창의 예약한 주소 이름(`RESERVED_APP_IDS`)이 아니다. 팀 템플릿의 필요한 앱도 이 규칙을 따른다 */
export const validAppId = (id: string): boolean => ID.test(id) && !id.includes("--") && !RESERVED_APP_IDS.includes(id);

const WEB = /^https?:\/\/[^\s/]+/;

const decode = Schema.decodeUnknownOption(AppManifest);

/** 매니페스트를 읽는다. 읽지 못하면 이유를 해요체로 돌려준다(설치 API 가 그대로 답한다) */
const withoutRetired = (input: unknown): unknown =>
    typeof input === "object" && input !== null && "permissions" in input && Array.isArray(input.permissions)
        ? { ...input, permissions: input.permissions.filter((permission: unknown) => typeof permission !== "string" || !RETIRED.includes(permission)) }
        : input;

export const decodeManifest = (input: unknown): ManifestResult =>
{
    const decoded = decode(withoutRetired(input));

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "매니페스트의 형식이 맞지 않아요." };
    }

    const manifest = decoded.value;

    if (RESERVED_APP_IDS.includes(manifest.id))
    {
        return { ok: false, reason: `「${manifest.id}」은 앱 화면의 주소에 쓰는 이름이라 앱 번호로 쓸 수 없어요. 다른 번호를 적어 주세요.` };
    }

    if (!validAppId(manifest.id))
    {
        return { ok: false, reason: "앱 번호는 영문 소문자로 시작하고 소문자 · 숫자 · 하이픈만 써요." };
    }

    if (!WEB.test(manifest.server.url))
    {
        return { ok: false, reason: "서버 주소는 http 나 https 로 시작해야 해요." };
    }

    if (manifest.webhook !== undefined && !WEB.test(manifest.webhook.url))
    {
        return { ok: false, reason: "웹훅 주소는 http 나 https 로 시작해야 해요." };
    }

    if (manifest.agents?.manageUrl !== undefined && !WEB.test(manifest.agents.manageUrl))
    {
        return { ok: false, reason: "에이전트 권한 화면의 주소는 http 나 https 로 시작해야 해요." };
    }

    if (manifest.opens?.some((rule) => (rule.urls ?? []).length === 0 && (rule.mediaTypes ?? []).length === 0) === true)
    {
        return { ok: false, reason: "opens 의 한 줄에는 열 수 있는 주소(urls)나 파일 형식(mediaTypes)을 적어 주세요." };
    }

    const wrongType = manifest.opens?.flatMap((rule) => rule.mediaTypes ?? []).find((pattern) => !validMediaPattern(pattern));

    if (wrongType !== undefined)
    {
        return { ok: false, reason: `열 수 있는 파일 형식 「${wrongType}」의 형식이 맞지 않아요. 예: application/pdf, image/*` };
    }

    const wrong = manifest.opens?.flatMap((rule) => rule.urls ?? []).find((pattern) => !validOpenPattern(pattern));

    if (wrong !== undefined)
    {
        return { ok: false, reason: `열 수 있는 주소 「${wrong}」의 형식이 맞지 않아요. 예: https://www.notion.so/*` };
    }

    return { ok: true, manifest };
};

export const hasPermission = (manifest: Pick<AppManifest, "permissions">, permission: AppPermission): boolean => manifest.permissions.includes(permission);
