"use client";

import { useEffect, useState } from "react";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Card } from "@os-playground/ui/components/card";
import { Link as LinkIcon } from "@os-playground/ui/icons";

import { connectionsOf, type Connections } from "@/lib/connectionsApi";
import { PendingCardList } from "@/components/screen/Pending";
import { ErrorText } from "@/components/screen/ErrorText";

import { AgentAccounts } from "./AgentAccounts";
import { AppConnection } from "./AppConnection";

/**
 * 앱의 연결을 모아 보는 목록. 앱 › 내 연결(`me`)과 팀 설정의 연결(`team:<번호>`)이 끼운다. 지켜지는 앱마다 이름과 그 자리의 연결 상태 · 단추가 선다.
 *
 * ⚠ 개인의 연결은 DM 안이 아니라 이 목록에서 맺는다. 연결은 조직 · 앱 · 주인에 걸친 상태다
 *    (`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 * ⚠ 공개 채널은 조직 전체 연결을 쓴다. 그 연결은 조직 소유자만 맺어서 다른 사람에게는 상태만 선다.
 * ⚠ 「내 연결」에서 조직 소유자가 보면, 에이전트를 받는 앱의 줄 아래에 배포마다의 에이전트 계정이 선다(`AgentAccounts`, 2026-11-06).
 * ⚠ 채널의 창(팀 정보의 설정 · 프로젝트의 「연결」)은 서버가 읽은 목록을 받아 `ConnectionRows` 로 그린다. 화면이 읽는 `ConnectionList` 는 「내 연결」만 쓴다.
 * ⚠ 사용자 지정 › 커넥터의 「내 항목」은 커넥터 표 아래에 이 목록을 둔다. 표에 이미 선 앱(`inTable`)은 연결 단추를 빼고 에이전트 계정이 있을 때만 선다.
 *    표에 없는 앱(매니페스트로 설치한 지켜지는 앱)은 여기서만 연결한다. 남는 줄이 없으면 아무것도 세우지 않는다.
 */
interface ListProps
{
    /** `me` 이거나 채널의 열쇠(`team:<번호>` · `project:<번호>`) */
    readonly target: string;
    /** 목록 위에 세울 한 줄 */
    readonly note?: string;
    /** 그 자리가 조직 전체 연결을 쓸 때(공개 채널) 대신 세울 한 줄 */
    readonly orgNote?: string;
    /** 다른 곳(커넥터 표)에서 이미 연결 단추가 선 앱 번호 */
    readonly inTable?: ReadonlyArray<string>;
}

/** 「내 연결」의 목록. 화면이 그 자리의 연결을 읽어 `ConnectionRows` 로 그린다 */
export function ConnectionList(props: ListProps)
{
    const [listed, setListed] = useState<Connections | null | undefined>(null);
    const { target } = props;

    useEffect(() =>
    {
        void connectionsOf(target).then(setListed);
    }, [target]);

    return listed === null ? <PendingCardList label="앱 연결" tile detail={false} /> : <ConnectionRows {...props} listed={listed} />;
}

/** 읽은 연결(`undefined` 면 읽지 못했다)을 그린다. 채널의 창은 서버가 읽어 넘긴다 */
export function ConnectionRows({ target, note, orgNote, inTable, listed }: ListProps & { readonly listed: Connections | undefined })
{
    if (listed === undefined)
    {
        return <ErrorText>연결을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const line = listed.holder === "org" && orgNote !== undefined ? orgNote : note;
    const elsewhere = new Set(inTable ?? []);
    const rows = listed.rows.filter((row) => !elsewhere.has(row.appId) || row.agents !== undefined);

    if (rows.length === 0)
    {
        return inTable === undefined ? <EmptyState media={<LinkIcon className="size-6" aria-hidden />} title="연결할 앱이 없어요" /> : null;
    }

    return (
        <div data-slot="connection-list" data-holder={listed.holder} data-reveal="" className="flex flex-col gap-3">
            {line === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{line}</p>}
            <ul aria-label="앱 연결" className="flex flex-col gap-2">
                {rows.map((row) => (
                    <li key={row.appId} data-app={row.appId}>
                        <Card className="gap-3 px-4 py-3">
                            <div className="flex items-center gap-3">
                                <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted font-semibold">{row.name.slice(0, 1)}</span>
                                <span className="font-medium">{row.name}</span>
                                {elsewhere.has(row.appId)
                                    ? null
                                    : (
                                        <span className="ml-auto flex shrink-0 items-center gap-1">
                                            <AppConnection appId={row.appId} appName={row.name} holder={target === "me" ? "me" : listed.holder} initial={row} />
                                        </span>
                                    )}
                            </div>
                            {row.agents === undefined ? null : <AgentAccounts appId={row.appId} appName={row.name} initial={row.agents} />}
                        </Card>
                    </li>
                ))}
            </ul>
        </div>
    );
}
