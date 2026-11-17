"use client";

import { Fragment, useState, type ReactNode } from "react";

import { Button } from "@os-playground/ui/components/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@os-playground/ui/components/resizable";
import { ExternalLink, X } from "@os-playground/ui/icons";

import { columnsOf } from "@/lib/panelColumns";

/**
 * 오른쪽 칸. 연 사이드 패널들이 한 열에 둘까지 위아래로 나뉘어 서고, 셋째부터는 다음 열로 넘어간다(넷이면 2×2).
 *
 * ⚠ 사이드 패널마다 헤더를 갖는다. 왼쪽에 이름, 오른쪽에 그 사이드 패널만의 버튼(`tools`, 백그라운드 작업의 「완료한 작업 삭제」 등) · 크게 보기 · 닫기가 선다.
 * ⚠ 크게 보기를 누르면 그 사이드 패널만 오른쪽 칸을 다 쓰고, 다시 누르면 돌아온다. 크게 본 사이드 패널을 닫으면 남은 사이드 패널이 다시 나뉘어 선다.
 * ⚠ 칸 사이의 핸들로 높이와 열의 너비를 나눈다. `react-resizable-panels` 4 버전은 문자열을 백분율로 읽는다(`packages/blocks/CLAUDE.md`).
 * ⚠ 크게 보기의 글리프는 디자인 시스템에 「최대화」가 없어 바깥으로 여는 화살표를 빌려 쓴다.
 */
export interface PanelSpec
{
    readonly key: string;
    readonly title: ReactNode;
    /** 사이드 패널의 이름(화면 읽기 프로그램이 읽는 구역 이름). 헤더의 제목이 텍스트가 아닐 때 준다. 백그라운드 작업이 한 겹 들어가면 제목이 「‹ 에이전트 이름」이 된다 */
    readonly label?: string;
    readonly tools?: ReactNode;
    readonly body: ReactNode;
    /** 헤더의 「크게 보기」(오른쪽 칸을 다 쓰기)를 세울지. 앱 화면처럼 제 「크게 보기」를 헤더에 두는 사이드 패널은 `false` 다 */
    readonly maximizable?: boolean;
}

export function RightPanels({ panels, onClose }: { readonly panels: ReadonlyArray<PanelSpec>; readonly onClose: (key: string) => void })
{
    const [maximized, setMaximized] = useState<string | null>(null);
    const focused = maximized !== null && panels.some((panel) => panel.key === maximized) ? maximized : null;
    const shown = focused === null ? panels : panels.filter((panel) => panel.key === focused);

    const columns = columnsOf(shown);

    return (
        <div data-slot="right-panels" className="flex h-full min-h-0 flex-col border-l border-border">
            <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
                {columns.map((column, at) => (
                    <Fragment key={`column-${at}`}>
                        {at === 0 ? null : <ResizableHandle aria-label="칸 너비" />}
                        <ResizablePanel minSize="20%" defaultSize={`${Math.floor(100 / columns.length)}%`}>
                            <ResizablePanelGroup orientation="vertical" data-slot="right-panels-column" className="h-full min-h-0">
                                {column.map((panel, index) => (
                                    <Fragment key={panel.key}>
                                        {index === 0 ? null : <ResizableHandle aria-label="칸 높이" />}
                                        <ResizablePanel minSize="15%" defaultSize={`${Math.floor(100 / column.length)}%`}>
                                            <PanelBox panel={panel} focused={focused === panel.key} onFocus={() => setMaximized((current) => (current === panel.key ? null : panel.key))} onClose={() => onClose(panel.key)} />
                                        </ResizablePanel>
                                    </Fragment>
                                ))}
                            </ResizablePanelGroup>
                        </ResizablePanel>
                    </Fragment>
                ))}
            </ResizablePanelGroup>
        </div>
    );
}

function PanelBox({ panel, focused, onFocus, onClose }: { readonly panel: PanelSpec; readonly focused: boolean; readonly onFocus: () => void; readonly onClose: () => void })
{
    return (
        <section aria-label={panel.label ?? (typeof panel.title === "string" ? panel.title : panel.key)} className="flex h-full min-h-0 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border pr-2 pl-4">
                <h2 className="min-w-0 truncate font-medium">{panel.title}</h2>
                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                    {panel.tools}
                    {panel.maximizable === false ? null : (
                        <Button variant="ghost" size="icon-sm" aria-label={focused ? "원래 크기로" : "크게 보기"} onClick={onFocus}>
                            <ExternalLink aria-hidden />
                        </Button>
                    )}
                    <Button variant="ghost" size="icon-sm" aria-label="닫기" onClick={onClose}><X aria-hidden /></Button>
                </div>
            </header>
            <div className="min-h-0 flex-1 overflow-auto">{panel.body}</div>
        </section>
    );
}
