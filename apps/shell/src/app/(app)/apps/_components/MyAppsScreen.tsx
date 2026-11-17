"use client";

import type { ReactNode } from "react";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Blocks } from "@os-playground/ui/icons";

import { MyConnectors } from "@/components/apps/MyConnectors";
import type { ViewParams } from "@/components/customize/view";
import { ErrorText } from "@/components/screen/ErrorText";
import { PendingFlatRows } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { SkillReviewQueue } from "@/app/(app)/skills/_components/SkillReviewQueue";
import { paths } from "@/lib/paths";
import { useViewer } from "@/lib/useViewer";

import type { MyAppsData } from "../_lib/loadAppsPage";

import { AppsSection } from "./AppsIndex";
import { AppsToolbar } from "./AppsToolbar";
import { MyAppList } from "./MyAppRows";
import { filterRows, myAppRows, myAppSections, sourceHintsOf } from "./myApps";

/**
 * 「내 앱」 모두 보기(2026-11-17, `/apps/mine`, 실물 Claude 의 Your plugins). 「← 앱」 · 제목 · 위 줄이 위에 붙어 있고 줄만 굴러간다(`ScreenFrame` 의 `sticky`).
 *
 * - 「확인이 필요해요」: 연결이 끝난 앱. 강조한 둥근 줄에 형편의 배지와 「다시 연결하기」가 선다. 없으면 묶음이 서지 않는다.
 * - 「켜짐」: 커넥터만 든 연결된 앱(「커넥터」)과 나머지 쓸 수 있는 앱(「다른 앱」: 커넥터와 스킬 · 스킬 · 조직 앱)의 두 작은 묶음이다.
 * - 「꺼짐」: 설치했지만 아직 연결하지 않아 쓸 수 없는 앱. 줄마다 「연결하기」가 선다.
 * - 아래에 스킬의 심사 대기(심사자에게만)와 「내 연결」(커넥터 표 · 앱 연결)이 선다.
 *
 * ⚠ 칩과 검색은 모든 묶음을 함께 거른다. 묶음들은 「설치한 앱」 한 영역에 들어 e2e 와 화면 읽기가 한 자리에서 찾는다.
 * ⚠ 「기본 제공」(제품과 함께 오는 스킬)의 접힌 한 줄은 그 데이터가 아직 없어 두지 않았다.
 */
const BACK = { label: "앱", href: paths.apps() };

function Group({ title, children }: { readonly title: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-1">
            <h3 className="pt-2 text-[length:var(--ui-text-sm)] text-muted-foreground">{title}</h3>
            {children}
        </div>
    );
}

function Installed({ data, params }: { readonly data: MyAppsData; readonly params: ViewParams })
{
    const viewer = useViewer();

    if (data.apps === undefined)
    {
        return <ErrorText>앱 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const { hints, myConnectors } = sourceHintsOf(data.storeApps, data.storeConnectors, viewer);
    const rows = filterRows(myAppRows(data.apps, data.orgApps ?? [], hints, myConnectors), params.kind, params.query);
    const sections = myAppSections(rows);

    if (rows.length === 0)
    {
        return <EmptyState media={<Blocks className="size-6" aria-hidden />} title={params.query.trim() === "" ? "아직 설치한 앱이 없어요" : `「${params.query.trim()}」에 맞는 앱이 없어요`} />;
    }

    return (
        <section aria-label="설치한 앱" className="flex flex-col gap-10">
            {sections.attention.length === 0 ? null : <AppsSection title="확인이 필요해요"><MyAppList label="확인이 필요한 앱" rows={sections.attention} look="attention" /></AppsSection>}
            {sections.connectors.length + sections.others.length === 0
                ? null
                : (
                    <AppsSection title="켜짐">
                        {sections.connectors.length === 0 ? null : <Group title="커넥터"><MyAppList label="켜진 커넥터" rows={sections.connectors} /></Group>}
                        {sections.others.length === 0 ? null : <Group title="다른 앱"><MyAppList label="켜진 다른 앱" rows={sections.others} /></Group>}
                    </AppsSection>
                )}
            {sections.off.length === 0 ? null : <AppsSection title="꺼짐"><MyAppList label="꺼진 앱" rows={sections.off} /></AppsSection>}
        </section>
    );
}

export function MyAppsScreen({ data, params }: { readonly data: MyAppsData; readonly params: ViewParams })
{
    return (
        <ScreenFrame title="내 앱" back={BACK} toolbar={<AppsToolbar place="mine" />} width="content" sticky>
            <div className="flex flex-col gap-10">
                <Installed data={data} params={params} />
                {data.orgApps === undefined ? <ErrorText size="sm">조직 앱을 읽지 못했어요. 새로고침해 주세요.</ErrorText> : null}
                <SkillReviewQueue rows={data.queue} />
                <section id="connections" aria-label="내 연결" className="flex flex-col gap-3">
                    <h2 className="font-medium">내 연결</h2>
                    <MyConnectors view={data.connections} />
                </section>
            </div>
        </ScreenFrame>
    );
}

/** 「내 앱」이 오기 전. 같은 머리 · 위 줄에 줄 자리가 막대로 선다 */
export function MyAppsPending()
{
    return (
        <ScreenFrame title="내 앱" back={BACK} toolbar={<AppsToolbar place="mine" />} width="content" sticky>
            <AppsSection title="켜짐"><ul aria-busy className="flex flex-col"><PendingFlatRows /></ul></AppsSection>
        </ScreenFrame>
    );
}
