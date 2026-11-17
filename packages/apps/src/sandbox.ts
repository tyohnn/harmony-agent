import { notification } from "./bridge";

/**
 * 화면의 출처. 앱의 화면은 셸과 다른 출처의 샌드박스 프록시 iframe 안에서, 그 프록시가 만든 안쪽 iframe 에 선다.
 *
 * ⚠ **셸과 화면은 출처가 달라야 한다(MCP Apps 명세의 MUST).** 화면에는 `allow-scripts allow-same-origin` 을 준다. 화면이 제
 *    출처의 localStorage · 쿠키를 쓰고, 밖으로 보내는 요청에 `Origin: null` 이 아니라 제 출처가 담기게 하려는 것이다.
 * ⚠ **출처는 포트가 아니라 호스트 이름으로 나눈다.** 쿠키는 포트를 가리지 않아서, 같은 호스트의 다른 포트에 화면을 열면 셸의
 *    쿠키가 화면에 보인다. 그래서 `<이름>.sandbox.localhost` 처럼 하위 도메인 하나를 앱마다 준다(Chromium 은 `*.localhost` 를
 *    제 컴퓨터로 푼다). 배포할 때는 와일드카드 도메인을 같은 서버에 물리고 프레임(`WIDGET_SANDBOX_ORIGIN`)만 바꾼다.
 * ⚠ 이름은 앱이 적은 출처(`ui.domain` · ChatGPT 의 `openai/widgetDomain`)가 있으면 그 주소의 점을 하이픈으로 바꿔 짓고(ChatGPT 의
 *    `www-example-com.oaiusercontent.com` 과 같은 방식) 뒤에 `--<앱 번호>` 를 붙이고, 없으면 `app--<앱 번호>` 다. 앱 번호에는 하이픈
 *    둘이 들지 않으므로 앱이 적은 출처에서 하이픈 둘이 나오면 버린다. 그래야 한 앱이 다른 앱의 기본 출처를 빌리지 못한다.
 * ⚠ **이름에는 항상 앱 번호가 든다.** 출처는 앱이 제 리소스에 적는 값이라, 앱 번호 없이 지으면 악의적인 앱이 다른 앱의 `ui.domain` 을
 *    그대로 적어 같은 출처(같은 저장소 · DOM)를 나눠 쓴다. 첫 `--` 앞은 출처, 뒤는 앱 번호라 두 앱의 이름이 겹치지 않는다.
 * ⚠ 이중 iframe 의 메시지(`sandbox-proxy-ready` · `sandbox-resource-ready`)는 명세가 이 구조를 위해 따로 잡아 둔 이름이다.
 *    프록시는 이 둘을 빼고 모든 메시지를 그대로 건넨다.
 */
export const SANDBOX_PROXY_READY = "ui/notifications/sandbox-proxy-ready";

export const SANDBOX_RESOURCE_READY = "ui/notifications/sandbox-resource-ready";

/** 프록시 iframe 과 화면 iframe 의 sandbox. 폼 제출을 함께 연다 */
export const VIEW_SANDBOX = "allow-scripts allow-same-origin allow-forms";

/** 화면 출처의 기본 프레임. `{label}` 에 이름, `{port}` 에 셸의 포트가 들어간다 */
export const DEFAULT_SANDBOX_ORIGIN = "http://{label}.sandbox.localhost:{port}";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const field = (value: unknown, key: string): unknown => (isRecord(value) ? value[key] : undefined);

/** DNS 이름 하나. 63자까지이고 하이픈으로 시작하거나 끝나지 않는다 */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** 앱이 적은 화면의 출처. MCP Apps 의 `ui.domain` 을 먼저 보고, 없으면 ChatGPT 의 `openai/widgetDomain` 을 본다 */
export const widgetDomainOf = (resourceMeta: unknown): string | undefined =>
{
    const standard = field(field(resourceMeta, "ui"), "domain");
    const legacy = field(resourceMeta, "openai/widgetDomain");

    return typeof standard === "string" ? standard : typeof legacy === "string" ? legacy : undefined;
};

/** 출처나 호스트 이름을 DNS 이름 하나로 옮긴다. 옮길 수 없거나 하이픈 둘이 생기면 `undefined` */
const domainLabel = (domain: string): string | undefined =>
{
    const host = domain.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "");
    const label = host.split(".").join("-");

    return LABEL.test(label) && !label.includes("--") ? label : undefined;
};

/** 화면 출처의 이름. 앱이 적은 출처에 앱 번호를 붙여 짓고(`<출처>--<앱 번호>`), 없거나 63자를 넘으면 `app--<앱 번호>` 다 */
export const sandboxLabel = (appId: string, resourceMeta: unknown): string =>
{
    const domain = widgetDomainOf(resourceMeta);
    const fromDomain = domain === undefined ? undefined : domainLabel(domain);
    const owned = fromDomain === undefined ? undefined : `${fromDomain}--${appId}`;

    return owned !== undefined && LABEL.test(owned) ? owned : `app--${appId}`;
};

/** 출처의 프레임에 이름과 포트를 넣는다. 포트가 비었으면(기본 포트) `:{port}` 를 삭제한다 */
export const sandboxOrigin = (template: string, label: string, port: string): string =>
    template.replace("{label}", label).replace(":{port}", port === "" ? "" : `:${port}`);

/** 프레임에서 화면 출처들의 공통 꼬리(호스트 이름)를 읽는다. `http://{label}.sandbox.localhost:{port}` 면 `sandbox.localhost` */
export const sandboxSuffix = (template: string): string =>
    template.replace(/^[a-z]+:\/\//, "").replace(/[:/].*$/, "").replace(/^\{label\}\./, "");

/** 요청의 Host 가 화면 출처면 그 이름을 돌려준다. 꼬리 아래 이름 하나가 아니면 `undefined` */
export const labelOfHost = (host: string, suffix: string): string | undefined =>
{
    const name = host.toLowerCase().replace(/:\d+$/, "");
    const tail = `.${suffix.toLowerCase()}`;

    if (!name.endsWith(tail))
    {
        return undefined;
    }

    const label = name.slice(0, -tail.length);

    return LABEL.test(label) ? label : undefined;
};

/** 화면이 달라는 브라우저 권한과 그 Permission Policy 이름. 명세가 적은 넷만 받는다 */
const FEATURES = [["camera", "camera"], ["microphone", "microphone"], ["geolocation", "geolocation"], ["clipboardWrite", "clipboard-write"]] as const;

export type WidgetPermission = typeof FEATURES[number][0];

/** 리소스의 `ui.permissions` 에서 아는 권한만 선택한다 */
export const permissionsOf = (resourceMeta: unknown): Readonly<Partial<Record<WidgetPermission, Record<string, never>>>> =>
{
    const asked = field(field(resourceMeta, "ui"), "permissions");

    return Object.fromEntries(FEATURES.filter(([key]) => isRecord(field(asked, key))).map(([key]) => [key, {}]));
};

/** iframe 의 `allow`. 프록시와 화면 두 겹에 같은 값을 준다(권한은 겹마다 넘겨 줘야 닿는다) */
export const allowOf = (resourceMeta: unknown): string =>
{
    const granted = permissionsOf(resourceMeta);

    return FEATURES.filter(([key]) => granted[key] !== undefined).map(([, feature]) => feature).join("; ");
};

/** 테두리와 바탕을 둘지. `ui.prefersBorder` 를 먼저 보고, 없으면 `openai/widgetPrefersBorder` 를 본다. 둘 다 없으면 호스트가 정한다 */
export const prefersBorderOf = (resourceMeta: unknown): boolean | undefined =>
{
    const standard = field(field(resourceMeta, "ui"), "prefersBorder");
    const legacy = field(resourceMeta, "openai/widgetPrefersBorder");

    return typeof standard === "boolean" ? standard : typeof legacy === "boolean" ? legacy : undefined;
};

/**
 * 리소스 목록(`resources/list`)의 `_meta` 와 리소스를 읽은 답의 `_meta` 를 합친다.
 *
 * ⚠ `ui` 는 통째로 선택한다. 읽은 답에 있으면 그것을, 없으면 목록의 것을 쓴다(명세의 예시 코드가 `content.ui ?? listing.ui` 다).
 *    나머지 키는 읽은 답이 앞선다.
 */
export const mergeResourceMeta = (listing: unknown, content: unknown): unknown =>
{
    if (!isRecord(listing))
    {
        return content;
    }

    if (!isRecord(content))
    {
        return listing;
    }

    const ui = content.ui ?? listing.ui;

    return { ...listing, ...content, ...(ui === undefined ? {} : { ui }) };
};

/** 프록시에 화면의 HTML 을 넘기는 알림. CSP 는 프록시 문서의 HTTP 헤더가 이미 걸었고 안쪽 문서가 물려받는다 */
export const resourceReady = (html: string, permissions: Readonly<Partial<Record<WidgetPermission, Record<string, never>>>>, sandbox: string = VIEW_SANDBOX) =>
    notification(SANDBOX_RESOURCE_READY, { html, sandbox, permissions });
