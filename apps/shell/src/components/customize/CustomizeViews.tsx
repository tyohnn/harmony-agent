"use client";

import { use } from "react";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Layers } from "@os-playground/ui/icons";

import { TemplatesList } from "@/app/(app)/teams/templates/_components/TemplatesList";
import type { TemplateRow } from "@/lib/templatesApi";

import { viewParamsOf } from "./view";

/**
 * 사용자 지정 › 팀 템플릿의 「내 항목 / 탐색」. 페이지가 `searchParams` 의 약속을 기다리지 않고 넘기면 여기서 `use()` 로 읽는다.
 * 위 줄(`ViewSwitch`)은 사용자 지정의 공통 프레임(`CustomizeFrame`)이 주소만 보고 그린다.
 * 스킬 · 커넥터 · 앱은 「앱」 한 화면으로 옮겼다(2026-11-16, `apps/_components/AppsView.tsx`).
 */
type Search = Promise<{ view?: string; q?: string }>;

/** `templates` 는 서버가 읽은 목록이다(「내 항목」일 때만 읽는다). 읽지 못했으면 `undefined` 다 */
export function TemplatesView({ searchParams, templates }: { readonly searchParams: Search; readonly templates?: ReadonlyArray<TemplateRow> | undefined })
{
    const params = viewParamsOf(use(searchParams));

    return params.view === "mine"
        ? <TemplatesList templates={templates} query={params.query} />
        : <EmptyState media={<Layers className="size-6" aria-hidden />} title="게시된 템플릿이 아직 없어요" description="팀 설정에서 만든 템플릿은 내 항목에서 볼 수 있어요." />;
}
