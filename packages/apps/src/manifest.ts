import { Option, Schema } from "effect";

/**
 * 앱 매니페스트. 앱은 MCP 서버 하나(도구와 화면 틀)와 웹훅 구독과 권한으로 선다(7단계 App SDK v0).
 *
 * ⚠ **MCP 서버는 ChatGPT 와 Claude 에 붙이던 것을 그대로 쓴다.** 도구의 `_meta.ui.resourceUri`(MCP Apps)나
 *    `openai/outputTemplate`(ChatGPT)이 화면 틀을 가리키면 그 화면이 대화 안에 선다. 여기서 더 적는 것은 우리가 주는 둘이다.
 *    - 웹훅(`webhook`): 장부에 사건이 덧붙을 때 종류와 번호만 실어 보낸다. 내용은 앱이 읽기 API 로 가져간다(`webhooks.ts`).
 *    - 권한(`permissions`): 읽기 API 가 돌려주는 범위와 화면이 할 수 있는 일을 정한다.
 * ⚠ **훅은 앱에 보내지 않는다.** 훅은 커널 안의 동기 제어(승인 · 녹취)에만 쓴다. 앱이 필요한 것은 장부에 쌓인 대화다.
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
 * | `conversation.read` | 읽기 API 가 그 앱의 도구가 불린 차례의 사람 말과 답까지 돌려준다. 없으면 그 앱의 도구 호출과 답만 돌려준다 |
 * | `memory.read` | 배포의 메모리를 읽는다. v0 에서는 받아 두기만 하고 아직 허용하는 일이 없다 |
 * | `agent.wake` | 앱의 MCP Events 로 배포를 깨운다(8b). 사람이 배포마다 받을 사건을 골라 구독해야 깨우고, 없으면 구독하지 못한다 |
 *
 * ⚠ **화면이 말을 보내는 일(`ui/message` · `sendFollowUpMessage`)과 다음 차례의 문맥을 붙이는 일(`ui/update-model-context`)은
 *    권한이 아니다.** Claude 와 ChatGPT 가 모든 화면에 허용하므로 여기서도 묻지 않는다. 사람이 동의해야 하는 것은 쌓인 대화와
 *    메모리를 읽는 일, 그리고 사람이 부르지 않았는데 배포의 세션을 여는 일이다.
 * ⚠ 예전 권한 이름(`message.send` · `context.add`)을 적은 매니페스트도 읽는다. 그 이름은 걸러 버린다(`RETIRED`).
 */
export const PERMISSIONS = ["conversation.read", "memory.read", "agent.wake"] as const;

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
});

export type AppManifest = typeof AppManifest.Type;

export type ManifestResult =
    | { readonly ok: true; readonly manifest: AppManifest }
    | { readonly ok: false; readonly reason: string };

const ID = /^[a-z][a-z0-9-]{1,39}$/;

/** 앱 번호로 쓸 수 있는가. 영문 소문자로 시작하고 소문자 · 숫자 · 하이픈만 쓰며 하이픈을 겹쳐 쓰지 않는다. 팀 템플릿의 필요한 앱도 이 규칙을 따른다 */
export const validAppId = (id: string): boolean => ID.test(id) && !id.includes("--");

const WEB = /^https?:\/\/[^\s/]+/;

const decode = Schema.decodeUnknownOption(AppManifest);

/** 매니페스트를 읽는다. 읽지 못하면 까닭을 해요체로 돌려준다(설치 API 가 그대로 답한다) */
const withoutRetired = (input: unknown): unknown =>
    typeof input === "object" && input !== null && "permissions" in input && Array.isArray(input.permissions)
        ? { ...input, permissions: input.permissions.filter((permission: unknown) => typeof permission !== "string" || !RETIRED.includes(permission)) }
        : input;

export const decodeManifest = (input: unknown): ManifestResult =>
{
    const decoded = decode(withoutRetired(input));

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "매니페스트의 모양이 맞지 않아요." };
    }

    const manifest = decoded.value;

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

    return { ok: true, manifest };
};

export const hasPermission = (manifest: Pick<AppManifest, "permissions">, permission: AppPermission): boolean => manifest.permissions.includes(permission);
