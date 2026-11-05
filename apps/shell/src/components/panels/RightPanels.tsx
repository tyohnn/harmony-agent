"use client";

import { Fragment, useState, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@os-playground/ui/components/resizable";
import { ExternalLink, X } from "@os-playground/ui/icons";

/**
 * 오른쪽 칸. 연 곁칸들이 위에서 아래로 나뉘어 선다(실물 앱의 화면 사진: 위에 연 곁칸, 아래에 「계획」).
 *
 * ⚠ 곁칸마다 머리를 갖는다. 왼쪽에 이름, 오른쪽에 그 곁칸만의 단추(`tools`, 백그라운드 작업의 「완료한 작업 지우기」 등) · 크게 보기 · 닫기가 선다.
 * ⚠ 크게 보기를 누르면 그 곁칸만 오른쪽 칸을 다 쓰고, 다시 누르면 돌아온다. 크게 본 곁칸을 닫으면 남은 곁칸이 다시 나뉘어 선다.
 * ⚠ 칸 사이의 손잡이로 높이를 나눈다. `react-resizable-panels` 4 판은 문자열을 백분율로 읽는다(`packages/blocks/CLAUDE.md`).
 * ⚠ 크게 보기의 글리프는 디자인 시스템에 「최대화」가 없어 바깥으로 여는 화살표를 빌려 쓴다.
 */
export interface PanelSpec
{
    readonly key: string;
    readonly title: ReactNode;
    /** 곁칸의 이름(화면 읽기 프로그램이 읽는 구역 이름). 머리의 제목이 글이 아닐 때 준다. 백그라운드 작업이 한 겹 들어가면 제목이 「‹ 에이전트 이름」이 된다 */
    readonly label?: string;
    readonly tools?: ReactNode;
    readonly body: ReactNode;
}

export function RightPanels({ panels, onClose }: { readonly panels: ReadonlyArray<PanelSpec>; readonly onClose: (key: string) => void })
{
    const [maximized, setMaximized] = useState<string | null>(null);
    const focused = maximized !== null && panels.some((panel) => panel.key === maximized) ? maximized : null;
    const shown = focused === null ? panels : panels.filter((panel) => panel.key === focused);

    return (
        <div data-slot="right-panels" className="flex h-full min-h-0 flex-col border-l border-border">
            <ResizablePanelGroup orientation="vertical" className="min-h-0 flex-1">
                {shown.map((panel, index) => (
                    <Fragment key={panel.key}>
                        {index === 0 ? null : <ResizableHandle aria-label="곁칸 높이" />}
                        <ResizablePanel minSize="15%" defaultSize={`${Math.floor(100 / shown.length)}%`}>
                            <section aria-label={panel.label ?? (typeof panel.title === "string" ? panel.title : panel.key)} className="flex h-full min-h-0 flex-col">
                                <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border pr-2 pl-4">
                                    <h2 className="min-w-0 truncate font-medium">{panel.title}</h2>
                                    <div className="ml-auto flex shrink-0 items-center gap-0.5">
                                        {panel.tools}
                                        <Button
                                            variant="ghost"
                                            size="icon-sm"
                                            aria-label={focused === panel.key ? "원래 크기로" : "크게 보기"}
                                            onClick={() => setMaximized((current) => (current === panel.key ? null : panel.key))}
                                        >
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
