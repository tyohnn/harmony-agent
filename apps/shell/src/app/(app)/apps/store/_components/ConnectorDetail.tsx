"use client";

import { catalogDetails } from "@os-playground/apps";

import { DetailFrame } from "@/components/screen/DetailFrame";
import { ErrorText } from "@/components/screen/ErrorText";

import type { ConnectorPage } from "../../_lib/loadConnectors";
import { ConnectorHeader } from "./ConnectorHeader";
import { ConnectorSidebar } from "./ConnectorSidebar";
import { ConnectorTools } from "./ConnectorTools";
import { ConnectorTopBar } from "./ConnectorTopBar";
import { sideFields } from "./connector-detail";

/**
 * 커넥터 하나의 상세(`/customize/connectors/<슬러그>`). 실물 Claude 의 커넥터 상세를 따른다: 위 줄(「← 커넥터」 · 「링크 복사」) · 머리(로고 · 이름 · 상태 · `···`) ·
 * 구분선 · 두 칸(본문 약 2/3: 소개 · 주요 기능 · 도구, 옆 정보 약 1/3). `lg` 미만에서는 한 칸으로 쌓이고 옆 정보가 본문 밑으로 간다.
 *
 * ⚠ 소개와 주요 기능은 카탈로그의 `details` 에서 슬러그로 찾는다(`catalogDetails`). DB 표에는 그 칸이 없다. 없는 커넥터(내가 올린 것)는 한 줄 설명이 소개를 대신하고
 *    「주요 기능」은 그리지 않는다.
 * ⚠ **커넥터 · 연결마다의 상태 · 도구 권한 · 쓰는 에이전트는 서버가 함께 읽어 넘긴다**(`ConnectorPage`, `apps/_lib/loadConnectors.ts`). 설치 · 이름 바꾸기 · 연결 끊기 · 키 저장 ·
 *    도구 권한 저장은 Server Action 이고 끝나면 서버가 다시 그린다.
 * ⚠ 조각 나눔: 머리 `ConnectorHeader`(설치 시트 · `···` 메뉴 포함) · 옆 정보 `ConnectorSidebar` · 도구 `ConnectorTools`. 순수 판정은 `connector-detail.ts` 다.
 */
export function ConnectorDetail({ page }: { readonly page: ConnectorPage | undefined })
{
    if (page === undefined)
    {
        return <DetailFrame><ConnectorTopBar /><ErrorText>커넥터를 찾지 못했어요.</ErrorText></DetailFrame>;
    }

    const { row } = page;
    const { connector } = row;
    const details = connector.owner.kind === "platform" ? catalogDetails(connector.slug) : undefined;
    const fields = sideFields({ connector, methods: row.methods, tools: row.scan?.listed === true ? row.scan.tools : undefined, users: page.users });

    return (
        <DetailFrame>
            <ConnectorTopBar />
            <ConnectorHeader page={page} />
            <hr className="border-border" />
            <div className="grid gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-10">
                    <section aria-label="소개" className="flex flex-col gap-4">
                        {details === undefined
                            ? (connector.description === undefined ? null : <p>{connector.description}</p>)
                            : (
                                <>
                                    <p>{details.intro}</p>
                                    <h2 className="font-semibold">주요 기능</h2>
                                    <ul className="flex list-disc flex-col gap-2 pl-5">
                                        {details.features.map((feature) => <li key={feature.title}><strong className="font-semibold">{feature.title}</strong>: {feature.text}</li>)}
                                    </ul>
                                </>
                            )}
                    </section>
                    <ConnectorTools page={page} />
                </div>
                <ConnectorSidebar fields={fields} />
            </div>
        </DetailFrame>
    );
}
