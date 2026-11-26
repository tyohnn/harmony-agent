import type { Client, Progress } from "@modelcontextprotocol/client";
import { listingMetaOf, MAX_PAGES, nextCursor, widgetCallable } from "@os-playground/apps";

/**
 * 앱 서버의 목록을 여러 쪽까지 읽고, 화면이 호출한 도구의 시간 제한과 진행 알림을 정한다(7b).
 *
 * ⚠ **목록은 `nextCursor` 가 없을 때까지 읽는다.** 첫 쪽만 읽으면 둘째 쪽의 도구는 화면 프레임도 묻지 않을 도구도 되지 못한다.
 * ⚠ **리소스 목록이 없는 서버도 있다.** `resources/list` · `resources/templates/list` 가 실패하면 빈 목록으로 본다. 화면 프레임의
 *    `_meta` 는 그때 읽은 답의 것만 쓴다.
 * ⚠ 화면이 호출한 도구는 오래 걸릴 수 있다. 진행 알림이 오면 제한 시간을 다시 세고(`resetTimeoutOnProgress`), 모두 합쳐 10분을
 *    넘기지 않는다. 화면이나 사람이 멈추면 신호(`signal`)로 끊고, SDK 가 앱 서버에 `notifications/cancelled` 를 보낸다.
 */
export const LIST_TIMEOUT_MS = 8_000;

/** 화면이 호출한 도구가 진행 알림 없이 기다리는 시간 */
export const CALL_IDLE_MS = 60_000;

/** 화면이 호출한 도구가 진행 알림을 받으며 기다리는 가장 긴 시간 */
export const CALL_TOTAL_MS = 10 * 60_000;

type Tool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];

type Resource = Awaited<ReturnType<Client["listResources"]>>["resources"][number];

type ResourceTemplate = Awaited<ReturnType<Client["listResourceTemplates"]>>["resourceTemplates"][number];

/** 쪽마다 읽어 모은다. 같은 커서를 되풀이하거나 `MAX_PAGES` 를 넘으면 멈춘다 */
const allPages = async <T>(read: (cursor: string | undefined) => Promise<{ readonly items: ReadonlyArray<T>; readonly nextCursor?: string }>): Promise<ReadonlyArray<T>> =>
{
    const items: Array<T> = [];
    const seen = new Set<string>();
    let cursor: string | undefined;

    for (let page = 0; page < MAX_PAGES; page += 1)
    {
        const got = await read(cursor);

        items.push(...got.items);
        cursor = nextCursor(got, seen);

        if (cursor === undefined)
        {
            break;
        }

        seen.add(cursor);
    }

    return items;
};

const params = (cursor: string | undefined): { cursor: string } | undefined => (cursor === undefined ? undefined : { cursor });

export const listAllTools = async (client: Client): Promise<ReadonlyArray<Tool>> =>
    allPages(async (cursor) =>
    {
        const page = await client.listTools(params(cursor), { timeout: LIST_TIMEOUT_MS });

        return { items: page.tools, ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }) };
    });

// ⚠ 리소스와 템플릿은 MCP 의 선택 기능이라 받지 않는 서버가 많다. 그 서버는 「없는 메서드」로 답하므로 빈 목록이 맞고, 기록하면 턴마다 같은 줄이 쌓인다
export const listAllResources = async (client: Client): Promise<ReadonlyArray<Resource>> =>
    allPages(async (cursor) =>
    {
        const page = await client.listResources(params(cursor), { timeout: LIST_TIMEOUT_MS });

        return { items: page.resources, ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }) };
    }).catch(() => []);

export const listAllTemplates = async (client: Client): Promise<ReadonlyArray<ResourceTemplate>> =>
    allPages(async (cursor) =>
    {
        const page = await client.listResourceTemplates(params(cursor), { timeout: LIST_TIMEOUT_MS });

        return { items: page.resourceTemplates, ...(page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor }) };
    }).catch(() => []);

/** 목록이 그 화면 프레임에 적은 `_meta`. 서버에 리소스 목록이 없으면 `undefined` 다 */
export const listingMeta = async (client: Client, uri: string): Promise<unknown> =>
{
    const resources = await listAllResources(client);
    const found = resources.find((resource) => resource.uri === uri);

    return found === undefined ? listingMetaOf([], await listAllTemplates(client), uri) : found._meta;
};

/** 화면에서 호출할 수 있는 도구만 선택한다. 화면의 `tools/list` 에 돌려준다 */
export const widgetTools = (tools: ReadonlyArray<Tool>): ReadonlyArray<Tool> => tools.filter((tool) => widgetCallable(tool._meta));

/** 화면이 호출한 도구를 넘길 때의 선택. 진행 알림 · 멈춤 · 넣은 값 고치기(파일 매개변수) */
export interface CallOptions
{
    readonly signal?: AbortSignal;
    readonly onProgress?: (progress: Progress) => void;
    /** 도구 설명의 `_meta` 를 보고 넣은 값을 고친다. `undefined` 를 돌려주면 호출하지 않고 `invalid` 로 끝낸다 */
    readonly prepare?: (toolMeta: unknown, args: Readonly<Record<string, unknown>>) => Promise<Readonly<Record<string, unknown>> | undefined>;
    /**
     * 누가 부르는가. 기본은 화면(`widget`)이라 화면이 부를 수 있는 도구만 부른다. 워크플로(`workflow`)는 모델이 보는 도구만 부른다(`modelVisible`, 2026-11-26). 코드를 모델이 짜기 때문이다.
     * 연결 · 범위 · 보류한 도구의 판정은 둘이 같다
     */
    readonly caller?: "widget" | "workflow";
}

/** SDK 요청의 선택. 진행 알림을 받으면 제한 시간을 다시 센다 */
export const requestOptions = (options: CallOptions) => ({
    timeout: CALL_IDLE_MS,
    maxTotalTimeout: CALL_TOTAL_MS,
    resetTimeoutOnProgress: true,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
    // ⚠ 진행 알림을 듣지 않는 쪽도 `onprogress` 를 건다. 그래야 SDK 가 요청에 progressToken 을 실어 앱이 진행을 알릴 수 있다
    onprogress: (progress: Progress) => options.onProgress?.(progress),
});
