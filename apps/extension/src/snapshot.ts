/**
 * 확장의 순수한 조각(2026-11-09). 쪽을 에이전트가 읽을 글로 옮기고(`snapshotText`), 탭에 번호를 짓고(`TabRefs`), 창의 주소를 확인한다(`connectionIssue`).
 * chrome API 를 부르지 않아 vitest 로 잰다. chrome 과 잇는 일은 `background.ts` 가 한다.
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

/** 이름이 없으면 싣지 않는 묶음 역할 */
const GROUPING = new Set(["generic", "none", "presentation", "group", "LineBreak", "InlineTextBox", "StaticText"]);

const text = (value: { readonly value?: unknown } | undefined): string => (typeof value?.value === "string" ? value.value.trim() : "");

/** 한 줄에 실을 이름의 길이 */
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

/** 창의 주소가 맞지 않으면 그 까닭. https 와 내 컴퓨터의 http 만 받는다(열쇠가 평문으로 바깥에 나가지 않게) */
export const connectionIssue = (server: string): string | undefined =>
{
    if (!URL.canParse(server))
    {
        return "주소의 모양이 맞지 않아요.";
    }

    const url = new URL(server);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";

    return url.protocol === "https:" || (url.protocol === "http:" && local) ? undefined : "https 주소를 적어 주세요. 내 컴퓨터에서 연 창은 http://localhost도 돼요.";
};
