import Link from "next/link";
import { Children, isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CodeBlock } from "@os-playground/ui/blocks/code-block";
import { ArrowRight, ExternalLink, Link as LinkIcon } from "@os-playground/ui/icons";

import { cardsOf, isInternalHref } from "../_lib/blocks";
import { anchorMaker, plainHeading } from "../_lib/headings";
import { remarkCallouts } from "../_lib/remarkCallouts";
import { DocCallout } from "./DocCallout";
import { DocCopyButton } from "./DocCopyButton";

/**
 * 문서의 본문을 서버에서 그린다. 제목에는 목차(`tocOf`)와 같은 규칙으로 앵커를 달고, 코드 블록에는 복사 단추를,
 * `cards` 펜스는 카드 묶음으로, `[!NOTE]` 로 시작하는 인용은 안내 상자로 그린다.
 *
 * ⚠ 날것의 HTML 은 그리지 않는다(react-markdown 의 기본). 본문은 저장소에 커밋한 글이지만 같은 규칙을 둔다.
 */
const textOf = (node: ReactNode): string =>
{
    if (typeof node === "string" || typeof node === "number")
    {
        return String(node);
    }

    if (Array.isArray(node))
    {
        return node.map(textOf).join("");
    }

    return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";
};

/** 펜스 코드의 언어 뒤에 적은 말(```toml orbital.toml)을 코드 블록의 제목으로 쓴다 */
const metaOf = (node: unknown): string | undefined =>
{
    if (typeof node !== "object" || node === null || !("children" in node) || !Array.isArray(node.children))
    {
        return undefined;
    }

    const code: unknown = node.children[0];

    if (typeof code !== "object" || code === null || !("data" in code))
    {
        return undefined;
    }

    const data: unknown = code.data;

    return typeof data === "object" && data !== null && "meta" in data && typeof data.meta === "string" && data.meta.trim() !== ""
        ? data.meta.trim()
        : undefined;
};

const calloutKindOf = (node: unknown): string | undefined =>
{
    if (typeof node !== "object" || node === null || !("properties" in node))
    {
        return undefined;
    }

    const properties: unknown = node.properties;

    return typeof properties === "object" && properties !== null && "dataCallout" in properties && typeof properties.dataCallout === "string"
        ? properties.dataCallout
        : undefined;
};

function Heading({ level, id, children }: { readonly level: 2 | 3; readonly id: string; readonly children: ReactNode })
{
    const Tag = level === 2 ? "h2" : "h3";

    return (
        <Tag
            id={id}
            className={level === 2
                ? "group mt-12 mb-4 flex scroll-mt-24 items-center gap-2 border-b border-border pb-2 text-2xl font-semibold tracking-tight first:mt-0"
                : "group mt-8 mb-3 flex scroll-mt-24 items-center gap-2 text-lg font-semibold"}
        >
            {children}
            <a href={`#${id}`} aria-label={`${plainHeading(textOf(children))} 링크`} className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
                <LinkIcon aria-hidden className="size-4" />
            </a>
        </Tag>
    );
}

function Cards({ source }: { readonly source: string })
{
    return (
        <div className="not-prose my-6 grid gap-3 sm:grid-cols-2">
            {cardsOf(source).map((card) => (
                <Link
                    key={card.href + card.title}
                    href={card.href}
                    className="group flex flex-col gap-1 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary"
                >
                    <span className="flex items-center justify-between font-medium text-foreground">
                        {card.title}
                        <ArrowRight aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                    </span>
                    <span className="text-sm text-muted-foreground">{card.description}</span>
                </Link>
            ))}
        </div>
    );
}

const componentsFor = (): Components =>
{
    const anchor = anchorMaker();

    return {
        h1: ({ children }) =>
        {
            anchor(plainHeading(textOf(children)));

            return <h2 className="mt-12 mb-4 text-2xl font-semibold">{children}</h2>;
        },
        h2: ({ children }) => <Heading level={2} id={anchor(plainHeading(textOf(children)))}>{children}</Heading>,
        h3: ({ children }) => <Heading level={3} id={anchor(plainHeading(textOf(children)))}>{children}</Heading>,
        h4: ({ children }) => <h4 className="mt-6 mb-2 font-semibold">{children}</h4>,
        p: ({ children }) => <p className="my-4 leading-7 text-foreground/90">{children}</p>,
        ul: ({ children }) => <ul className="my-4 list-disc space-y-2 pl-6 marker:text-muted-foreground">{children}</ul>,
        ol: ({ children }) => <ol className="my-4 list-decimal space-y-2 pl-6 marker:text-muted-foreground">{children}</ol>,
        li: ({ children }) => <li className="leading-7 text-foreground/90">{children}</li>,
        strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
        hr: () => <hr className="my-10 border-border" />,
        blockquote: ({ children }) => <blockquote className="my-4 border-l-2 border-border pl-4 text-muted-foreground">{children}</blockquote>,
        aside: ({ node, children }) => <DocCallout kind={calloutKindOf(node)}>{children}</DocCallout>,
        a: ({ children, href = "" }) => isInternalHref(href) || href.startsWith("#")
            ? <Link className="font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary" href={href}>{children}</Link>
            : (
                <a className="inline-flex items-center gap-0.5 font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary" href={href} target="_blank" rel="noreferrer">
                    {children}
                    <ExternalLink aria-hidden className="size-3" />
                </a>
            ),
        code: ({ children }) => <code className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>,
        pre: ({ node, children }) =>
        {
            const child = Children.toArray(children)[0];
            const className = isValidElement<{ className?: string }>(child) ? child.props.className ?? "" : "";
            const language = /language-([\w+-]+)/.exec(className)?.[1];
            const code = textOf(children).replace(/\n$/, "");

            if (language === "cards")
            {
                return <Cards source={code} />;
            }

            return <CodeBlock className="my-5" size="md" title={metaOf(node) ?? language ?? "text"} code={code} action={<DocCopyButton text={code} />} />;
        },
        table: ({ children }) => (
            <div className="my-6 overflow-x-auto rounded-xl border border-border">
                <table className="w-full border-collapse text-sm">{children}</table>
            </div>
        ),
        thead: ({ children }) => <thead className="bg-muted/50">{children}</thead>,
        th: ({ children }) => <th className="border-b border-border px-4 py-2.5 text-left font-semibold whitespace-nowrap">{children}</th>,
        td: ({ children }) => <td className="border-b border-border/60 px-4 py-2.5 align-top leading-6 text-foreground/90">{children}</td>,
    };
};

export function DocMarkdown({ source }: { readonly source: string })
{
    return (
        <div data-slot="doc-markdown" className="text-base break-words [&_tr:last-child_td]:border-b-0">
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkCallouts]} components={componentsFor()}>{source}</ReactMarkdown>
        </div>
    );
}
