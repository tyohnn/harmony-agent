"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Code, Copy, Eye } from "@os-playground/ui/icons";

import { Markdown } from "@/components/Markdown";

import { isMarkdownPath, splitSkillText } from "./skillText";

/**
 * 줄 번호가 붙은 텍스트 편집기(2026-11-10, 실물 Claude 의 스킬 만들기 편집 칸). 상자의 높이는 항상 같고(`h-80`, 파일을 바꿔도 다이얼로그가 흔들리지 않게) 길어지면 안에서 스크롤한다.
 * 마크다운 파일이면 위 오른쪽에 「미리 보기 / 코드」 토글이, 모든 파일에 「복사」가 선다.
 *
 * ⚠ 줄이 넘치지 않게 줄바꿈을 끄고(`wrap="off"`) 가로로 스크롤한다. 줄바꿈하면 줄 번호와 텍스트 줄이 어긋난다.
 * ⚠ 텍스트 칸의 이름(`label`)은 호출한 쪽이 정한다. 화면 읽기가 파일마다 구별해 읽는다.
 */
export function LineEditor({ path, value, onChange, label, id, minRows = 10 }: {
    readonly path: string;
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly label: string;
    readonly id?: string;
    readonly minRows?: number;
})
{
    const [preview, setPreview] = useState(false);
    const [copied, setCopied] = useState(false);
    const lines = value.split("\n").length;
    const markdown = isMarkdownPath(path);

    return (
        <div data-slot="line-editor" className="flex h-80 flex-col rounded-xl border border-border bg-muted/30">
            <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-2">
                <span className="min-w-0 truncate font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{`/${path}`}</span>
                <div className="flex items-center gap-1">
                    {markdown
                        ? (
                            <div role="group" aria-label="보기 방식" className="flex rounded-md bg-muted p-0.5">
                                <Button type="button" size="icon-sm" variant={preview ? "secondary" : "ghost"} aria-label="미리 보기" aria-pressed={preview} onClick={() => setPreview(true)}><Eye aria-hidden /></Button>
                                <Button type="button" size="icon-sm" variant={preview ? "ghost" : "secondary"} aria-label="코드" aria-pressed={!preview} onClick={() => setPreview(false)}><Code aria-hidden /></Button>
                            </div>
                        )
                        : null}
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={copied ? "복사했어요" : "복사"} onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true)).catch(() => undefined)}><Copy aria-hidden /></Button>
                </div>
            </div>
            {markdown && preview
                ? <div aria-label={`${path} 미리 보기`} className="min-h-0 flex-1 overflow-auto px-4 py-3"><Markdown text={splitSkillText(value).body} /></div>
                : (
                    <div className="flex min-h-0 flex-1 overflow-auto px-3 py-2">
                        <div aria-hidden className="select-none pr-3 text-right font-mono text-[length:var(--ui-text-xs)] leading-5 text-muted-foreground">
                            {Array.from({ length: lines }, (_, index) => <div key={index}>{index + 1}</div>)}
                        </div>
                        <textarea
                            id={id}
                            aria-label={label}
                            wrap="off"
                            rows={Math.max(minRows, lines)}
                            spellCheck={false}
                            value={value}
                            className="min-w-0 flex-1 resize-none border-0 bg-transparent font-mono text-[length:var(--ui-text-xs)] leading-5 outline-none"
                            onChange={(event) => onChange(event.target.value)}
                        />
                    </div>
                )}
        </div>
    );
}
