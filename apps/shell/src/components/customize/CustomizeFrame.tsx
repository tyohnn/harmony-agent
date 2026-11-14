"use client";

import { createContext, Suspense, use, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";

import { ScreenFrame } from "@/components/screen/ScreenFrame";

import { CustomizeTabs } from "./CustomizeTabs";

/**
 * 사용자 지정의 공통 프레임(2026-11-11). 제목 「사용자 지정」과 탭(스킬 · 커넥터 · 팀 템플릿)이 라우트 그룹 `(tabs)` 의 레이아웃에 서서, 탭을 오가도 프레임이 다시
 * 서지 않고 본문만 바뀐다. 탭 줄의 오른쪽 자리(`slot`)에는 각 탭이 제 도구(「내 항목 / 탐색」 · 검색 · 단추)를 `CustomizeBar` 로 끼운다.
 *
 * ⚠ 주소에 `?section=` 이 있으면(스킬 탐색의 「모두 보기」) 이 프레임을 쓰지 않고 본문이 제 프레임(「← 스킬」 · 묶음 이름)을 그린다.
 * ⚠ 탭의 도구는 클라이언트가 자리(`slot`)를 잡은 뒤에 끼워진다. 서버가 굽는 프레임에는 제목과 탭이 서고 도구 자리는 비어 있다.
 */
const SlotContext = createContext<HTMLElement | null>(null);

/** 탭 줄의 오른쪽 자리에 도구를 끼운다. 자리가 아직 없으면 아무것도 그리지 않는다 */
export function CustomizeBar({ children }: { readonly children: ReactNode })
{
    const slot = use(SlotContext);

    return slot === null ? null : createPortal(children, slot);
}

function TabsRow({ onSlot }: { readonly onSlot?: (node: HTMLElement | null) => void })
{
    return (
        <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-3">
            <CustomizeTabs />
            <div ref={onSlot} data-slot="customize-bar" className="flex min-w-0 flex-1 flex-wrap items-center gap-2 empty:hidden" />
        </div>
    );
}

function Inner({ children, onSlot }: { readonly children: ReactNode; readonly onSlot: (node: HTMLElement | null) => void })
{
    const section = useSearchParams().get("section");

    return section === null ? <ScreenFrame title="사용자 지정" toolbar={<TabsRow onSlot={onSlot} />}>{children}</ScreenFrame> : <>{children}</>;
}

export function CustomizeFrame({ children }: { readonly children: ReactNode })
{
    const [slot, setSlot] = useState<HTMLElement | null>(null);

    return (
        <SlotContext value={slot}>
            <Suspense fallback={<ScreenFrame title="사용자 지정" toolbar={<TabsRow />}>{children}</ScreenFrame>}>
                <Inner onSlot={setSlot}>{children}</Inner>
            </Suspense>
        </SlotContext>
    );
}
