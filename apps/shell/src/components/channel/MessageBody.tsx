"use client";

import { Fragment } from "react";

import { inlineOf, segmentsOf, type Inline } from "@/lib/channel";

/**
 * 메시지의 글. 구성원을 부른 `@이름` 은 멘션으로 칠하고, 서식 줄이 적은 줄 안 서식(굵게 · 기울임 · 취소선 · 코드 · 링크)을 그린다.
 *
 * ⚠ 줄바꿈은 적은 그대로 둔다. 목록과 인용은 마크다운 표시가 붙은 줄 그대로 보인다.
 * ⚠ 링크는 http · https 주소만이고 새 탭으로 연다.
 */
function Mark({ part }: { readonly part: Inline })
{
    switch (part.kind)
    {
        case "text":
            return <>{part.text}</>;
        case "bold":
            return <strong className="font-semibold">{part.text}</strong>;
        case "italic":
            return <em>{part.text}</em>;
        case "strike":
            return <s>{part.text}</s>;
        case "code":
            return <code className="rounded-[4px] bg-muted px-1 font-mono text-[0.9em]">{part.text}</code>;
        case "link":
            return <a href={part.href} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">{part.text}</a>;
    }
}

export function MessageBody({ text, names }: { readonly text: string; readonly names: ReadonlyArray<string> })
{
    return (
        <div className="leading-6 break-words whitespace-pre-wrap">
            {segmentsOf(text, names).map((segment, index) => (segment.kind === "mention"
                ? <span key={index} data-slot="mention" className="rounded-[4px] bg-primary/15 px-0.5 font-medium text-primary">@{segment.name}</span>
                : <Fragment key={index}>{inlineOf(segment.text).map((part, at) => <Mark key={at} part={part} />)}</Fragment>))}
        </div>
    );
}
