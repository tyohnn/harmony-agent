"use client";

import { Children, isValidElement, useState, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { CodeBlock } from "@os-playground/ui/blocks/code-block";
import { Button } from "@os-playground/ui/components/button";
import { Check, Copy } from "@os-playground/ui/icons";

import { markdownImage } from "@/lib/markdownImage";

/**
 * 답의 마크다운을 그린다. 클로드 코드처럼 굵게 · 목록 · 표 · 인용 · 코드를 그리고, 코드 블록에는 언어와 복사 단추를 단다.
 *
 * ⚠ **흘러나오는 중에도 그린다.** 닫히지 않은 코드 블록은 끝까지 코드로 보인다. 다 오면 다시 그린다.
 * ⚠ 날것의 HTML 은 그리지 않는다(react-markdown 의 기본). 모델이 적은 `<script>` 가 글로 보인다.
 * ⚠ 링크는 새 탭으로 연다.
 * ⚠ **바깥 주소의 그림은 그리지 않고 링크 글로 바꾼다**(2026-11-23, 보안 리뷰, `lib/markdownImage.ts`). 답 · 작업의 브리프를 연 사람의 브라우저가
 *    바깥으로 요청을 보내지 않게 한다. 같은 출처의 경로 · `data:image/` · `blob:` 만 그림으로 그린다.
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

function CopyButton({ text }: { readonly text: string })
{
    const [copied, setCopied] = useState(false);

    return (
        <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copied ? "복사했어요" : "복사"}
            onClick={() =>
            {
                void navigator.clipboard?.writeText(text).then(() =>
                {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1500);
                }).catch(() => undefined);
            }}
        >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        </Button>
    );
}

const components: Components = {
    pre: ({ children }) =>
    {
        const child = Children.toArray(children)[0];
        const className = isValidElement<{ className?: string }>(child) ? child.props.className ?? "" : "";
        const language = /language-([\w+-]+)/.exec(className)?.[1];
        const code = textOf(children).replace(/\n$/, "");

        return <CodeBlock className="my-3" size="sm" title={language ?? "코드"} code={code} action={<CopyButton text={code} />} />;
    },
    code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>,
    a: ({ children, href }) => <a className="text-primary underline underline-offset-4" href={href} target="_blank" rel="noreferrer">{children}</a>,
    img: ({ src, alt }) =>
    {
        const image = markdownImage(typeof src === "string" ? src : undefined, alt ?? "");

        switch (image.kind)
        {
            case "image":
                return <img className="my-2 max-w-full rounded" src={image.src} alt={image.alt} />;
            case "link":
                return <a className="text-primary underline underline-offset-4" href={image.href} target="_blank" rel="noreferrer">{image.text}</a>;
            case "text":
                return <>{image.text}</>;
        }
    },
    p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
    ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-6">{children}</ul>,
    ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-6">{children}</ol>,
    blockquote: ({ children }) => <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">{children}</blockquote>,
    h1: ({ children }) => <h3 className="mt-4 mb-2 text-[length:var(--ui-text-lg)] font-semibold">{children}</h3>,
    h2: ({ children }) => <h3 className="mt-4 mb-2 text-[length:var(--ui-text-md)] font-semibold">{children}</h3>,
    h3: ({ children }) => <h4 className="mt-3 mb-1 font-semibold">{children}</h4>,
    hr: () => <hr className="my-4 border-border" />,
    table: ({ children }) => <div className="my-3 overflow-x-auto"><table className="w-full border-collapse text-[length:var(--ui-text-sm)]">{children}</table></div>,
    th: ({ children }) => <th className="border-b border-border px-3 py-2 text-left font-medium">{children}</th>,
    td: ({ children }) => <td className="border-b border-border/60 px-3 py-2 align-top">{children}</td>,
};

export function Markdown({ text }: { readonly text: string })
{
    return (
        <div data-slot="markdown" className="leading-7 break-words">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{text}</ReactMarkdown>
        </div>
    );
}
