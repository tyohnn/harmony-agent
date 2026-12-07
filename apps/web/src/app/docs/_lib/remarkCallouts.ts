import { calloutOf } from "./blocks";

/**
 * 인용의 첫 줄이 `[!NOTE]` 같은 표시면 그 인용을 안내 상자(`<aside data-callout="note">`)로 바꾸는 remark 플러그인이다.
 * 표시는 글에서 걷고 나머지 마크다운(굵게 · 링크 · 목록)은 그대로 둔다.
 *
 * ⚠ mdast 의 타입 패키지를 이 앱이 따로 들이지 않으므로 노드를 `unknown` 으로 받아 모양을 확인하며 걷는다.
 */
type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node => typeof value === "object" && value !== null;

const childrenOf = (node: Node): ReadonlyArray<unknown> => (Array.isArray(node.children) ? node.children : []);

const markBlockquote = (node: Node): void =>
{
    const paragraph = childrenOf(node)[0];

    if (!isNode(paragraph) || paragraph.type !== "paragraph")
    {
        return;
    }

    const text = childrenOf(paragraph)[0];

    if (!isNode(text) || text.type !== "text" || typeof text.value !== "string")
    {
        return;
    }

    const callout = calloutOf(text.value);

    if (callout === undefined)
    {
        return;
    }

    text.value = callout.rest;
    node.data = { hName: "aside", hProperties: { dataCallout: callout.kind } };
};

const walk = (node: unknown): void =>
{
    if (!isNode(node))
    {
        return;
    }

    if (node.type === "blockquote")
    {
        markBlockquote(node);
    }

    for (const child of childrenOf(node))
    {
        walk(child);
    }
};

export const remarkCallouts = () => (tree: object): void => walk(tree);
