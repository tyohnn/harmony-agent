"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { blankConfig, fromDescription, type AgentConfig } from "@os-playground/agents";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Textarea } from "@os-playground/ui/components/textarea";
import { ArrowUp } from "@os-playground/ui/icons";

import { createAgent } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

import { TEMPLATES } from "./templates";

/**
 * 만들기. Console 의 「무엇을 만들고 싶으신가요?」를 따른다: 설명 한 칸, 템플릿 카드, 「빈 에이전트에서 시작하세요」.
 *
 * ⚠ Console 은 설명으로 모델이 초안을 짓는다. 이 창은 실물 열쇠가 생기기 전까지 설명을 이름 · 설명 · 프롬프트로 옮겨 만든다
 *    (`fromDescription`). 만들면 그 정의의 구성 탭으로 가서 고친다.
 */
export function CreateAgent()
{
    const router = useRouter();
    const [text, setText] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const create = (config: AgentConfig): void =>
    {
        setBusy(true);
        setError(null);
        void createAgent(config).then((created) =>
        {
            setBusy(false);

            if (created === undefined)
            {
                setError("에이전트를 만들지 못했어요. 다시 해 주세요.");

                return;
            }

            router.push(paths.agent(created.id));
        });
    };

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <Link href={paths.agents()} className="text-muted-foreground hover:text-foreground">에이전트</Link>
                <span className="text-muted-foreground">/</span>
                <span className="font-medium">만들기</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-8 px-6 py-12">
                    <div className="flex flex-col items-center gap-2 text-center">
                        <h1 className="text-[length:var(--ui-text-2xl)] font-semibold">무엇을 만들고 싶으신가요?</h1>
                        <p className="text-muted-foreground">에이전트를 설명하거나 시작할 템플릿을 선택하세요.</p>
                    </div>
                    <form
                        className="relative w-full max-w-3xl"
                        onSubmit={(event) =>
                        {
                            event.preventDefault();
                            create(fromDescription(text));
                        }}
                    >
                        <Textarea
                            aria-label="에이전트 설명"
                            rows={3}
                            value={text}
                            placeholder="README 와 코드가 다른 곳을 찾아 고치고, 고친 이유를 짧게 남기는 문서 에이전트…"
                            className="min-h-28 resize-none pr-14"
                            onChange={(event) => setText(event.target.value)}
                            onKeyDown={(event) =>
                            {
                                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && text.trim() !== "")
                                {
                                    event.preventDefault();
                                    create(fromDescription(text));
                                }
                            }}
                        />
                        <Button type="submit" size="icon-sm" aria-label="설명으로 만들기" className="absolute right-3 bottom-3" disabled={busy || text.trim() === ""}><ArrowUp aria-hidden /></Button>
                    </form>
                    {error === null ? null : <p role="alert" className="text-destructive">{error}</p>}
                    <ul aria-label="템플릿" className="grid w-full gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {TEMPLATES.map((template) => (
                            <li key={template.key}>
                                <button type="button" className="h-full w-full text-left" disabled={busy} onClick={() => create(template.config)}>
                                    <Card className="h-full gap-2 px-5 py-4 transition-colors hover:bg-muted/40">
                                        <span className="font-medium">{template.title}</span>
                                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{template.description}</span>
                                        <span className="mt-auto flex flex-wrap gap-1 pt-2">{template.tags.map((tag) => <Badge key={tag} variant="outline">{tag}</Badge>)}</span>
                                    </Card>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <p className="text-muted-foreground">
                        또는{" "}
                        <button type="button" className="text-primary underline-offset-4 hover:underline" disabled={busy} onClick={() => create(blankConfig("새 에이전트"))}>빈 에이전트에서 시작하세요</button>.
                    </p>
                </div>
            </div>
        </div>
    );
}
