/**
 * 앱 서버의 목록(`tools/list` · `resources/list` · `resources/templates/list`)을 읽는 규칙.
 *
 * ⚠ **목록은 여러 페이지일 수 있다.** 답에 `nextCursor` 가 있으면 그 값으로 다음 페이지을 읽는다. 서버가 같은 커서를 되풀이하거나 쪽이
 *    끝없이 이어지면 `MAX_PAGES` 에서 멈춘다.
 * ⚠ 화면 프레임의 `_meta.ui` 는 리소스 목록에도 적을 수 있다(MCP Apps 명세의 「Metadata Location」). 도구가 가리킨 `ui://` 주소가
 *    목록에 없으면 리소스 프레임(templates)의 `uriTemplate` 과 비교한다.
 */
export const MAX_PAGES = 20;

/** 다음 페이지의 커서. 없거나 앞서 받은 커서면 `undefined` 다 */
export const nextCursor = (page: { readonly nextCursor?: string }, seen: ReadonlySet<string>): string | undefined =>
    page.nextCursor === undefined || page.nextCursor === "" || seen.has(page.nextCursor) ? undefined : page.nextCursor;

const escape = (text: string): string => text.replace(/[.*+?^$()|[\]\\]/g, "\\$&");

/**
 * 리소스 프레임(RFC 6570)이 주소에 맞는가. 단순 치환(`{name}`)은 `/` 를 넘지 않는 한 덩이로, 나머지 표현(`{+path}` · `{/a}` 등)은 아무 텍스트로
 * 본다. 화면 프레임을 찾는 데만 쓰므로 값을 풀지는 않는다.
 */
export const matchesTemplate = (uriTemplate: string, uri: string): boolean =>
{
    const pattern = uriTemplate.split(/(\{[^}]*\})/).map((part) =>
    {
        if (!part.startsWith("{"))
        {
            return escape(part);
        }

        return /^\{[A-Za-z0-9_.,%]+\}$/.test(part) ? "[^/?#]+" : ".*";
    }).join("");

    return new RegExp(`^${pattern}$`).test(uri);
};

export interface ListedResource
{
    readonly uri: string;
    readonly _meta?: unknown;
}

export interface ListedTemplate
{
    readonly uriTemplate: string;
    readonly _meta?: unknown;
}

/** 목록이 그 주소에 적은 `_meta`. 리소스 목록을 먼저 보고, 없으면 처음 맞는 리소스 프레임의 것을 본다 */
export const listingMetaOf = (resources: ReadonlyArray<ListedResource>, templates: ReadonlyArray<ListedTemplate>, uri: string): unknown =>
    resources.find((resource) => resource.uri === uri)?._meta ?? templates.find((template) => matchesTemplate(template.uriTemplate, uri))?._meta;
