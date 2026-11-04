"use client";

import { Fragment, useState, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@os-playground/ui/components/resizable";
import { ExternalLink, X } from "@os-playground/ui/icons";

/**
 * 오른쪽 칸. 연 곁칸들이 위에서 아래로 나뉘어 선다(실물 앱의 화면 사진: 위에 「파일」, 아래에 「아티팩트」).
 *
 * ⚠ 곁칸마다 머리(이름 · 크게 보기 · 닫기)를 갖는다. 크게 보기를 누르면 그 곁칸만 오른쪽 칸을 다 쓰고, 다시 누르면 돌아온다.
 * ⚠ 칸 사이의 손잡이로 높이를 나눈다. `react-resizable-panels` 4 판은 문자열을 백분율로 읽는다(`packages/blocks/CLAUDE.md`).
 */
export interface PanelSpec
{
    readonly key: string;
    readonly title: ReactNode;
    readonly tools?: ReactNode;
    readonly body: ReactNode;
}

export function RightPanels({ panels, onClose }: { readonly panels: ReadonlyArray<PanelSpec>; readonly onClose: (key: string) => void })
{
    const [maximized, setMaximized] = useState<string | null>(null);
    const shown = maximized === null ? panels : panels.filter((panel) => panel.key === maximized);

    return (
        <div data-slot="right-panels" className="flex h-full min-h-0 flex-col border-l border-border">
            <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
                {shown.map((panel, index) => (
                    <Fragment key={panel.key}>
                        {index === 0 ? null : <ResizableHandle aria-label="곁칸 높이" />}
                        <ResizablePanel minSize="15%" defaultSize={`${Math.floor(100 / shown.length)}%`}>
                            <section aria-label={typeof panel.title === "string" ? panel.title : panel.key} className="flex h-full min-h-0 flex-col">
                                <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-3">
                                    <span className="font-medium">{panel.title}</span>
                                    <div className="ml-auto flex items-center gap-1">
                                        {panel.tools}
                                        <Button variant="ghost" size="icon-sm" aria-label={maximized === panel.key ? "원래 크기로" : "크게 보기"} onClick={() => setMaximized((current) => (current === panel.key ? null : panel.key))}>
                                            <ExternalLink aria-hidden />
                                        </Button>
                                        <Button variant="ghost" size="icon-sm" aria-label="닫기" onClick={() => onClose(panel.key)}><X aria-hidden /></Button>
                                    </div>
                                </header>
                                <div className="min-h-0 flex-1 overflow-auto">{panel.body}</div>
                            </section>
                        </ResizablePanel>
                    </Fragment>
                ))}
            </ResizablePanelGroup>
        </div>
    );
}
