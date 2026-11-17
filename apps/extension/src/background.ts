import { axNodesOf, pageOfSnapshot, snapshotText, TabRefs } from "./snapshot";

/**
 * 확장의 서비스 워커(2026-11-09, `docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md`).
 * 셸의 `/api/browser-links/commands` 에 잇기 키로 긴 폴링을 걸어 명령을 꺼내고, 「OS Playground」 탭 그룹의 탭에서 한 뒤 답한다.
 *
 * ⚠ **그룹 밖의 탭은 다루지 않는다.** 명령은 항상 그룹 안의 탭에서만 하고, 사람의 다른 탭은 읽지도 누르지도 않는다.
 * ⚠ 페이지의 텍스트는 `chrome.debugger`(CDP)의 접근성 트리로 읽는다. 붙은 탭 위에 Chrome 이 「디버깅 중」 띠를 표시하고, 그것이 지금 에이전트가 움직인다는 표시가 된다.
 * ⚠ 서비스 워커는 쉬면 잠든다. `chrome.alarms` 가 30초마다 실행해 끊긴 폴링을 다시 건다.
 * ⚠ 키는 `chrome.storage.local` 에만 두고 셸의 주소 말고 어디에도 보내지 않는다.
 */
const GROUP_TITLE = "OS Playground";
const POLL_WAIT_MS = 25_000;
const LOAD_WAIT_MS = 15_000;
/**
 * 서버가 한도를 주지 않았을 때의 상한(글자). 서버가 도구 결과를 자르는 `PAGE_TEXT_LIMIT`(16,000, 커널의 `system-tools/browser.ts`)와 짝이다.
 * ⚠ 그보다 작아야 끝에 붙인 이어 읽기 안내가 서버에서 잘리지 않는다. 한쪽을 바꾸면 다른 쪽도 본다.
 */
const SNAPSHOT_HARD_LIMIT = 15_000;

interface Settings
{
    readonly server: string;
    readonly token: string;
}

interface Command
{
    readonly id: string;
    readonly kind: string;
    readonly input: Readonly<Record<string, unknown>>;
}

type Result = Readonly<Record<string, unknown>>;

const tabRefs = new TabRefs();
/** 탭마다 마지막 snapshot 의 ref → DOM 노드 */
const lastRefs = new Map<number, Readonly<Record<string, number>>>();
let polling = false;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const settings = async (): Promise<Settings | undefined> =>
{
    const stored: unknown = await chrome.storage.local.get(["server", "token"]);

    return isRecord(stored) && typeof stored.server === "string" && typeof stored.token === "string" && stored.token !== "" ? { server: stored.server, token: stored.token } : undefined;
};

/**
 * 이 확장이 만든 그룹의 번호. 제목으로 찾지 않는다(보안 리뷰 2026-11-09): 사람이 같은 이름의 그룹을 만들어도 그 탭은 다루지 않는다.
 * 브라우저를 다시 열면 그룹 번호가 바뀌므로 `storage.session` 에 둔다.
 */
const ownGroup = async (): Promise<number | undefined> =>
{
    const stored: unknown = await chrome.storage.session.get("groupId");
    const groupId = isRecord(stored) && typeof stored.groupId === "number" ? stored.groupId : undefined;

    if (groupId === undefined)
    {
        return undefined;
    }

    return (await chrome.tabGroups.get(groupId).catch(() => undefined)) === undefined ? undefined : groupId;
};

/** 이 확장이 만든 그룹 안의 탭. 그룹이 없으면 빈 목록이다 */
const groupTabs = async (): Promise<ReadonlyArray<chrome.tabs.Tab>> =>
{
    const groupId = await ownGroup();

    return groupId === undefined ? [] : chrome.tabs.query({ groupId });
};

const activeTab = async (): Promise<chrome.tabs.Tab | undefined> =>
{
    const tabs = await groupTabs();

    return tabs.find((tab) => tab.active) ?? tabs.at(-1);
};

const waitLoaded = (tabId: number): Promise<void> =>
    new Promise((resolve) =>
    {
        const done = (): void =>
        {
            chrome.tabs.onUpdated.removeListener(listener);
            clearTimeout(timer);
            resolve();
        };
        const listener = (updated: number, change: { status?: string }): void =>
        {
            if (updated === tabId && change.status === "complete")
            {
                done();
            }
        };
        const timer = setTimeout(done, LOAD_WAIT_MS);

        chrome.tabs.onUpdated.addListener(listener);
    });

/** 탭 하나에 CDP 명령을 보낸다. 붙어 있지 않으면 붙인다 */
const cdp = async (tabId: number, method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
{
    const target = { tabId };

    try
    {
        return await chrome.debugger.sendCommand(target, method, params);
    }
    catch
    {
        // 붙어 있지 않으면 sendCommand 가 던진다. 붙인 뒤 한 번만 다시 하고, 그래도 실패하면 그 오류가 명령의 답(error)으로 간다
        await chrome.debugger.attach(target, "1.3");

        return chrome.debugger.sendCommand(target, method, params);
    }
};

const describeTab = (tab: chrome.tabs.Tab): Result => ({ tabId: tab.id === undefined ? "" : tabRefs.of(tab.id), title: tab.title ?? "", url: tab.url ?? "" });

const open = async (input: Result): Promise<Result> =>
{
    const url = typeof input.url === "string" ? input.url : "";

    // ⚠ 서버가 이미 거른 주소지만 키가 신뢰의 경계라 여기서도 http · https 만 연다
    if (!URL.canParse(url) || !["http:", "https:"].includes(new URL(url).protocol))
    {
        return { error: "http · https 주소만 열 수 있어요." };
    }

    const tab = await chrome.tabs.create({ url, active: true });

    if (tab.id === undefined)
    {
        return { error: "탭을 열지 못했어요." };
    }

    const known = await ownGroup();
    const groupId = await chrome.tabs.group({ tabIds: [tab.id], ...(known === undefined ? {} : { groupId: known }) });

    if (known === undefined)
    {
        await chrome.tabGroups.update(groupId, { title: GROUP_TITLE, color: "blue" });
        await chrome.storage.session.set({ groupId });
    }

    await waitLoaded(tab.id);

    return describeTab(await chrome.tabs.get(tab.id));
};

const snapshot = async (input: Result): Promise<Result> =>
{
    const tab = await activeTab();

    if (tab?.id === undefined)
    {
        return { error: "열린 탭이 없어요. browser_open 으로 먼저 여세요." }; // ux-writing: 모델이 읽는 도구의 답이다. 호출할 도구의 이름을 알려야 다음 걸음을 선택한다
    }

    const read = snapshotText(axNodesOf(await cdp(tab.id, "Accessibility.getFullAXTree")), { interactive: input.interactive === true });

    lastRefs.set(tab.id, read.refs);

    // ⚠ 페이지 전체를 보내지 않고 서버가 준 한도 안에서 나눠 보낸다. 아주 긴 페이지는 답의 상한(1MB)도 넘는다
    const page = pageOfSnapshot(read.text, {
        ...(typeof input.offset === "number" ? { offset: input.offset } : {}),
        ...(typeof input.find === "string" ? { find: input.find } : {}),
        limit: typeof input.limit === "number" && input.limit > 0 ? Math.min(input.limit, SNAPSHOT_HARD_LIMIT) : SNAPSHOT_HARD_LIMIT,
    });

    return { ...describeTab(tab), text: page.text, totalLines: page.total, from: page.from, to: page.to };
};

/** ref 가 가리키는 요소를 페이지의 객체로 */
const objectOf = async (tabId: number, ref: unknown): Promise<string | undefined> =>
{
    const backendNodeId = typeof ref === "string" ? lastRefs.get(tabId)?.[ref] : undefined;

    if (backendNodeId === undefined)
    {
        return undefined;
    }

    const resolved: unknown = await cdp(tabId, "DOM.resolveNode", { backendNodeId });

    return isRecord(resolved) && isRecord(resolved.object) && typeof resolved.object.objectId === "string" ? resolved.object.objectId : undefined;
};

const click = async (input: Result): Promise<Result> =>
{
    const tab = await activeTab();
    const objectId = tab?.id === undefined ? undefined : await objectOf(tab.id, input.ref);

    if (tab?.id === undefined || objectId === undefined)
    {
        return { error: `${String(input.ref)} 를 찾지 못했어요. browser_snapshot 으로 다시 읽어 주세요.` }; // ux-writing: 모델이 읽는 도구의 답이다. ref 와 호출할 도구의 이름이 다음 걸음이다
    }

    await cdp(tab.id, "Runtime.callFunctionOn", { objectId, functionDeclaration: "function() { this.scrollIntoView({ block: 'center' }); this.click(); }" });
    await waitLoaded(tab.id).catch(() => undefined);

    return describeTab(await chrome.tabs.get(tab.id));
};

const type = async (input: Result): Promise<Result> =>
{
    const tab = await activeTab();
    const objectId = tab?.id === undefined ? undefined : await objectOf(tab.id, input.ref);

    if (tab?.id === undefined || objectId === undefined)
    {
        return { error: `${String(input.ref)} 를 찾지 못했어요. browser_snapshot 으로 다시 읽어 주세요.` }; // ux-writing: 모델이 읽는 도구의 답이다. ref 와 호출할 도구의 이름이 다음 걸음이다
    }

    // ⚠ 텍스트는 키를 하나씩 보내지 않고 Input.insertText 로 넣는다. 한글 조합을 거치지 않아도 그대로 들어간다
    await cdp(tab.id, "Runtime.callFunctionOn", { objectId, functionDeclaration: "function() { this.focus(); if ('select' in this) { this.select(); } }" });
    await cdp(tab.id, "Input.insertText", { text: typeof input.text === "string" ? input.text : "" });

    return describeTab(await chrome.tabs.get(tab.id));
};

const tabs = async (input: Result): Promise<Result> =>
{
    if (typeof input.select === "string")
    {
        const tabId = tabRefs.tabOf(input.select);
        const inGroup = (await groupTabs()).some((tab) => tab.id === tabId);

        if (tabId === undefined || !inGroup)
        {
            return { error: `${input.select} 탭을 찾지 못했어요.` };
        }

        await chrome.tabs.update(tabId, { active: true });
    }

    return { tabs: (await groupTabs()).map((tab) => ({ ...describeTab(tab), active: tab.active })) };
};

const run = async (command: Command): Promise<Result> =>
{
    try
    {
        switch (command.kind)
        {
            case "open":
                return await open(command.input);
            case "snapshot":
                return await snapshot(command.input);
            case "click":
                return await click(command.input);
            case "type":
                return await type(command.input);
            case "tabs":
                return await tabs(command.input);
            default:
                return { error: `모르는 명령이에요: ${command.kind}` }; // ux-writing: 서버로 돌아가 모델이 읽는 답이다
        }
    }
    catch (error)
    {
        return { error: error instanceof Error ? error.message : String(error) };
    }
};

const commandOf = (body: unknown): Command | undefined =>
{
    const command = isRecord(body) ? body.command : undefined;

    return isRecord(command) && typeof command.id === "string" && typeof command.kind === "string" && isRecord(command.input)
        ? { id: command.id, kind: command.kind, input: command.input }
        : undefined;
};

/** 명령을 꺼내고 하고 답하기를 되풀이한다. 키가 없거나 401 이면 멈추고 배지로 알린다 */
const poll = async (): Promise<void> =>
{
    if (polling)
    {
        return;
    }

    polling = true;

    try
    {
        for (;;)
        {
            const current = await settings();

            if (current === undefined)
            {
                await chrome.action.setBadgeText({ text: "" });

                return;
            }

            const headers = { authorization: `Bearer ${current.token}` };
            const response = await fetch(`${current.server}/api/browser-links/commands?wait=${String(POLL_WAIT_MS)}`, { headers });

            if (response.status === 401)
            {
                await chrome.action.setBadgeText({ text: "!" });

                return;
            }

            // ⚠ 401 이 아닌 실패(500 · 429 …)는 곧바로 돌아온다. 쉬지 않고 다시 물으면 앓는 서버를 더 누르므로 루프를 끝내고 다음 알람(30초)에 맡긴다
            if (!response.ok)
            {
                return;
            }

            await chrome.action.setBadgeText({ text: "" });

            const command = commandOf(await response.json());

            if (command !== undefined)
            {
                const result = await run(command);

                await fetch(`${current.server}/api/browser-links/commands/${encodeURIComponent(command.id)}`, {
                    method: "POST",
                    headers: { ...headers, "content-type": "application/json" },
                    body: JSON.stringify({ result }),
                });
            }
        }
    }
    catch
    {
        // 셸에 연결하지 못했다. 다음 알람이 다시 건다
    }
    finally
    {
        polling = false;
    }
};

chrome.tabs.onRemoved.addListener((tabId) =>
{
    tabRefs.forget(tabId);
    lastRefs.delete(tabId);
});

void chrome.alarms.create("poll", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => void poll());
chrome.runtime.onStartup.addListener(() => void poll());
chrome.runtime.onInstalled.addListener(() => void poll());
chrome.storage.onChanged.addListener(() => void poll());
void poll();
