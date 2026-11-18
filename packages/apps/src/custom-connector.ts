import { newConnectionId, randomSuffix } from "./connection";
import { serverUrlAllowed } from "./connector";
import { validAppId, type AppManifest } from "./manifest";

/**
 * 커스텀 커넥터(2026-11-18, 실물 Claude 의 「커스텀 커넥터 추가」). 사람이 원격 MCP 서버의 주소 하나를 적어 더하는 앱이다.
 * 스토어 밖에서 사람이 직접 더하는 두 길 가운데 하나다(다른 하나는 플러그인 업로드, `addedFrom`).
 *
 * ⚠ 주소는 원격 MCP 서버다. https 이거나 루프백의 http 만 받는다(`serverUrlAllowed`). API 키를 받는 칸은 없고, 서버가 지켜지면 연결은 로그인이다.
 * ⚠ 권한은 청하지 않는다. 매니페스트는 서버 주소와 이름뿐이다.
 */
export interface CustomConnectorInput
{
    readonly url: string;
    readonly name: string;
}

export type CustomConnectorRead = { readonly ok: true; readonly input: CustomConnectorInput } | { readonly ok: false; readonly reason: string };

const NAME_LIMIT = 40;
const ID_LIMIT = 40;

// 제어 문자(줄바꿈 · 탭 포함) · 보이지 않는 서식 문자 · 꺾쇠. 이름은 연결 목록에 실려 모델 입력이 된다(`connection.ts` 와 같다)
const UNSAFE_NAME = /[\p{Cc}\p{Cf}<>]/u;

const GENERIC = new Set(["mcp", "www", "api", "com", "app", "dev", "io", "net", "org", "co", "ai", "server"]);

/** 주소의 호스트에서 흔한 앞뒤 말을 뺀 이름(`https://mcp.linear.app/mcp` → `linear`). 짓지 못하면 `undefined` 다 */
export const hostLabel = (url: string): string | undefined =>
{
    try
    {
        const labels = new URL(url).hostname.split(".").filter((label) => label !== "");

        return labels.find((label) => !GENERIC.has(label.toLowerCase()));
    }
    catch
    {
        return undefined;
    }
};

const field = (body: unknown, key: string): string =>
{
    if (typeof body !== "object" || body === null || !(key in body))
    {
        return "";
    }

    const value: unknown = Reflect.get(body, key);

    return typeof value === "string" ? value.trim() : "";
};

/** 창이 보낸 본문(`{ url, name? }`)을 읽는다. 이름을 비우면 주소의 호스트에서 짓는다 */
export const readCustomConnector = (body: unknown): CustomConnectorRead =>
{
    const url = field(body, "url");

    if (url === "" || !serverUrlAllowed(url))
    {
        return { ok: false, reason: "원격 MCP 서버의 https 주소를 적어 주세요." };
    }

    const rawName = typeof body === "object" && body !== null && "name" in body && typeof body.name === "string" ? body.name : "";

    if (UNSAFE_NAME.test(rawName))
    {
        return { ok: false, reason: "이름에는 줄바꿈이나 꺾쇠(< >)를 쓸 수 없어요." };
    }

    const name = field(body, "name") === "" ? hostLabel(url) ?? url : field(body, "name");

    return [...name].length > NAME_LIMIT ? { ok: false, reason: `이름을 ${NAME_LIMIT}자 안으로 적어 주세요.` } : { ok: true, input: { url, name } };
};

/**
 * 커스텀 커넥터의 앱 번호. 호스트에서 지은 이름을 앱 번호의 규칙(`validAppId`)에 맞게 다듬고, 그 사람이 이미 쓰는 번호이거나 규칙에 맞지 않으면
 * 꼬리(`<이름>-<무작위 4자>`)를 붙인다. 이름이 남지 않으면 `custom` 이다.
 */
export const customConnectorId = (url: string, taken: ReadonlySet<string>, draw: () => string = () => randomSuffix()): string =>
{
    const stem = (hostLabel(url) ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^[^a-z]+/, "").slice(0, ID_LIMIT).replace(/-+$/, "");
    const base = stem === "" ? "custom" : stem;

    return validAppId(base) && !taken.has(base) ? base : newConnectionId(base, taken, draw);
};

/** 커스텀 커넥터의 매니페스트. 서버 주소와 이름뿐이고 권한은 청하지 않는다 */
export const customConnectorManifest = (id: string, input: CustomConnectorInput): AppManifest => ({ id, name: input.name, server: { url: input.url }, permissions: [] });
