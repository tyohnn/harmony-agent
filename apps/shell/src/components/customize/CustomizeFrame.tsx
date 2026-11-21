"use client";

import type { ReactNode } from "react";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { CustomizeTabs } from "./CustomizeTabs";

/**
 * 사용자 지정의 공통 프레임(2026-11-11). 제목 「사용자 지정」과 탭(기본 앱)이 라우트 그룹 `(tabs)` 의 레이아웃에 서서, 탭을 오가도 프레임이 다시
 * 서지 않고 본문만 바뀐다. 스킬 · 커넥터는 2026-11-16 에 「앱」으로 옮겼고, 팀 템플릿은 팀과 함께 걷었다(2026-11-20).
 */
export function CustomizeFrame({ children }: { readonly children: ReactNode })
{
    return <ScreenFrame title="사용자 지정" toolbar={<div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-3"><CustomizeTabs /></div>}>{children}</ScreenFrame>;
}
