/**
 * 확장의 순수한 조각(2026-11-09). 페이지를 에이전트가 읽을 텍스트로 옮기고(`snapshotText`), 탭에 번호를 짓고(`TabRefs`), 셸의 주소를 확인한다(`connectionIssue`).
 * chrome API 를 호출하지 않아 vitest 로 테스트한다. chrome 과 잇는 일은 `background.ts` 가 한다.
 */

/** CDP `Accessibility.getFullAXTree` 의 노드 가운데 쓰는 칸 */
export interface AxNode
{
    readonly nodeId: string;
    readonly ignored?: boolean;
    readonly role?: { readonly value?: unknown };
    readonly name?: { readonly value?: unknown };
    readonly childIds?: ReadonlyArray<string>;
    readonly backendDOMNodeId?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const valueOf = (field: unknown): { readonly value?: unknown } | undefined => (isRecord(field) ? { value: field.value } : undefined);

/** `Accessibility.getFullAXTree` 의 답에서 노드를 읽는다. 모양이 다른 노드는 버린다 */
export const axNodesOf = (tree: unknown): ReadonlyArray<AxNode> =>
{
    const nodes = isRecord(tree) && Array.isArray(tree.nodes) ? tree.nodes : [];

    return nodes.flatMap((node): ReadonlyArray<AxNode> =>
    {
        if (!isRecord(node) || typeof node.nodeId !== "string")
        {
            return [];
        }

        const role = valueOf(node.role);
        const name = valueOf(node.name);
        const childIds = Array.isArray(node.childIds) ? node.childIds.filter((child): child is string => typeof child === "string") : undefined;

        return [{
            nodeId: node.nodeId,
            ...(node.ignored === true ? { ignored: true } : {}),
            ...(role === undefined ? {} : { role }),
            ...(name === undefined ? {} : { name }),
            ...(childIds === undefined ? {} : { childIds }),
            ...(typeof node.backendDOMNodeId === "number" ? { backendDOMNodeId: node.backendDOMNodeId } : {}),
        }];
    });
};

/** 누르거나 적을 수 있는 역할. 이 줄에만 ref 를 단다 */
const INTERACTIVE = new Set([
    "button", "link", "textbox", "searchbox", "checkbox", "radio", "combobox", "listbox", "option", "menuitem", "menuitemcheckbox", "menuitemradio",
    "switch", "tab", "slider", "spinbutton", "treeitem",
]);

/** 이름이 없으면 담지 않는 그룹 역할 */
const GROUPING = new Set(["generic", "none", "presentation", "group", "LineBreak", "InlineTextBox", "StaticText"]);

const text = (value: { readonly value?: unknown } | undefined): string => (typeof value?.value === "string" ? value.value.trim() : "");

/** 한 줄에 담을 이름의 길이 */
const NAME_LIMIT = 200;

export interface Snapshot
{
    readonly text: string;
    /** ref → 그 요소의 DOM 노드(`backendDOMNodeId`). 누르고 적을 때 쓴다 */
    readonly refs: Readonly<Record<string, number>>;
}

export const snapshotText = (nodes: ReadonlyArray<AxNode>, options: { readonly interactive: boolean }): Snapshot =>
{
    const byId = new Map(nodes.map((each) => [each.nodeId, each]));
    const children = new Set(nodes.flatMap((each) => each.childIds ?? []));
    const roots = nodes.filter((each) => !children.has(each.nodeId));
    const lines: Array<string> = [];
    const refs: Record<string, number> = {};
    let next = 1;

    const walk = (each: AxNode, depth: number): void =>
    {
        const role = text(each.role);
        const name = text(each.name).slice(0, NAME_LIMIT);
        const interactive = INTERACTIVE.has(role) && each.backendDOMNodeId !== undefined;
        const shown = each.ignored !== true && role !== "" && !(GROUPING.has(role) && name === "") && (!options.interactive || interactive);
        let below = depth;

        if (shown)
        {
            const ref = interactive ? `e${String(next++)}` : undefined;

            if (ref !== undefined && each.backendDOMNodeId !== undefined)
            {
                refs[ref] = each.backendDOMNodeId;
            }

            lines.push(`${"  ".repeat(options.interactive ? 0 : depth)}- ${role}${name === "" ? "" : ` ${JSON.stringify(name)}`}${ref === undefined ? "" : ` [ref=${ref}]`}`);
            below = depth + 1;
        }

        for (const child of each.childIds ?? [])
        {
            const found = byId.get(child);

            if (found !== undefined)
            {
                walk(found, below);
            }
        }
    };

    for (const root of roots)
    {
        walk(root, 0);
    }

    return { text: lines.join("\n"), refs };
};

/** 탭마다 `t1` · `t2` 꼴의 번호. 닫은 탭의 번호는 다시 쓰지 않는다(agent-browser 의 탭 번호와 같은 규칙) */
export class TabRefs
{
    private readonly ids = new Map<number, string>();
    private next = 1;

    of(tabId: number): string
    {
        const known = this.ids.get(tabId);

        if (known !== undefined)
        {
            return known;
        }

        const made = `t${String(this.next++)}`;

        this.ids.set(tabId, made);

        return made;
    }

    tabOf(ref: string): number | undefined
    {
        for (const [tabId, known] of this.ids)
        {
            if (known === ref)
            {
                return tabId;
            }
        }

        return undefined;
    }

    forget(tabId: number): void
    {
        this.ids.delete(tabId);
    }
}

/** 셸의 주소가 맞지 않으면 그 이유. https 와 내 컴퓨터의 http 만 받는다(키가 평문으로 바깥에 나가지 않게) */
export const connectionIssue = (server: string): string | undefined =>
{
    if (!URL.canParse(server))
    {
        return "주소 형식이 맞지 않아요.";
    }

    const url = new URL(server);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";

    return url.protocol === "https:" || (url.protocol === "http:" && local) ? undefined : "https 주소를 적어 주세요. 내 컴퓨터에서 연 OS Playground 는 http://localhost도 돼요.";
};

/** 나눠 읽은 페이지. `from` · `to` 는 0부터 센 줄의 범위(끝은 넣지 않음)이고, `text` 끝에 다음에 할 일을 적는다 */
export interface SnapshotPage
{
    readonly text: string;
    readonly total: number;
    readonly from: number;
    readonly to: number;
}

/** find 로 찾을 때 그 줄의 앞뒤로 함께 담는 줄 수 */
const AROUND = 2;

const clipLine = (line: string, room: number): string => (line.length > room ? `${line.slice(0, Math.max(0, room - 1))}…` : line);

/**
 * 긴 페이지를 한도(`limit` 글자) 안에서 나눠 담는다(2026-11-09). 모델의 컨텍스트에 페이지 하나가 통째로 들어가지 않게 한다.
 *
 * - 기본: `offset` 줄부터 한도까지. 잘렸으면 끝에 전체 줄 수와 이어 읽을 `offset` 을 적는다.
 * - `find`: 그 텍스트가 든 줄(대소문자를 가리지 않는다)과 앞뒤 두 줄을 줄 번호와 함께 담는다. 번호는 `offset` 과 같이 0부터 세어, 그대로 `offset` 으로 주면 그 줄부터 읽는다.
 *
 * ⚠ 한 줄이 한도보다 길어도 그 줄을 잘라 담는다. 빈 답을 주면 모델이 같은 `offset` 을 되풀이한다.
 */
export const pageOfSnapshot = (text: string, options: { readonly offset?: number; readonly find?: string; readonly limit: number }): SnapshotPage =>
{
    const lines = text === "" ? [] : text.split("\n");
    const total = lines.length;
    const needle = options.find?.trim().toLowerCase() ?? "";

    if (needle !== "")
    {
        const hits = lines.flatMap((line, index) => (line.toLowerCase().includes(needle) ? [index] : []));

        if (hits.length === 0)
        {
            return { text: `「${options.find?.trim() ?? ""}」이 든 줄이 없어요. 쪽은 ${String(total)}줄이에요.`, total, from: 0, to: 0 };
        }

        const shown = [...new Set(hits.flatMap((index) => Array.from({ length: AROUND * 2 + 1 }, (_, step) => index - AROUND + step)))]
            .filter((index) => index >= 0 && index < total)
            .sort((a, b) => a - b);
        const picked: Array<string> = [];
        let used = 0;
        let last = -1;

        for (const index of shown)
        {
            const line = `${index !== last + 1 && picked.length > 0 ? "…\n" : ""}${String(index)}: ${lines[index] ?? ""}`;

            if (used + line.length > options.limit && picked.length > 0)
            {
                break;
            }

            picked.push(clipLine(line, options.limit - used));
            used += line.length + 1;
            last = index;
        }

        const covered = hits.filter((index) => index <= last).length;
        const note = covered < hits.length ? `\n(「${options.find?.trim() ?? ""}」이 든 줄 ${String(hits.length)}곳 가운데 앞의 ${String(covered)}곳이에요. 줄 번호를 offset 으로 주면 그 근처를 읽어요)` : ""; // ux-writing: 모델이 읽는 도구의 답이다. offset 은 도구 입력의 이름이라 그대로 둔다

        return { text: `${picked.join("\n")}${note}`, total, from: shown[0] ?? 0, to: last + 1 };
    }

    const from = Math.max(0, Math.floor(options.offset ?? 0));

    if (from >= total && total > 0)
    {
        return { text: `쪽이 ${String(total)}줄이라 offset ${String(from)} 에는 읽을 것이 없어요.`, total, from, to: from };
    }

    const picked: Array<string> = [];
    let used = 0;
    let to = from;

    while (to < total)
    {
        const line = lines[to] ?? "";

        if (used + line.length > options.limit && picked.length > 0)
        {
            break;
        }

        picked.push(clipLine(line, options.limit - used));
        used += line.length + 1;
        to += 1;
    }

    const note = to < total ? `\n(줄 ${String(from + 1)}–${String(to)} / ${String(total)}. 이어 읽으려면 offset: ${String(to)}, 찾으려면 find)` : "";

    return { text: `${picked.join("\n")}${note}`, total, from, to };
};
