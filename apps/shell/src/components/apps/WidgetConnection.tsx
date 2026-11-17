"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";

import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

import { CONNECTIONS_PARAM } from "./ChannelConnectionsDialog";
import { CONNECTION_LABELS, connectionCopy } from "./connection";

/**
 * 대화 안의 앱 화면이 프레임을 읽지 못한 자리. 그 세션의 턴이 실제로 싣는 연결의 상태와, 그 연결을 맺는 자리로 가는 길을 세운다.
 *
 * ⚠ **화면 안에서는 연결하지 않는다**(사람의 결정). DM 의 화면은 그 앱 상세의 「내 연결」로(2026-11-17, `/apps/installed/<번호>`), 비공개 팀 채널은 팀 설정으로, 공개 채널과 사람 없는 세션은
 *    설치한 앱(조직 전체 연결)으로 보낸다(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 * ⚠ 맺는 자리가 다른 사람의 것(남의 DM 을 보는 소유자)이면 길을 세우지 않는다. 프로젝트 채널은 그 채널의 「연결」 창(`?connections=1`)으로 보낸다.
 * ⚠ 지켜지지 않는 앱이면 아무것도 그리지 않는다.
 * ⚠ 세션이 없으면 드라이브의 링크로 연 화면이다. 여는 사람의 연결로만 열므로 「내 연결」로 보낸다(2026-11-06).
 * ⚠ 범위가 모자란 도구가 있으면 연결됨 그대로 그 한 줄을 세우고, 길의 이름을 「권한 더 받기」로 둔다. 권한은 맺는 자리의 같은 단추로 받는다.
 */
const Seen = Schema.Struct({
    state: Schema.Literals(["not-connected", "connected", "needs-reconnect"]),
    protected: Schema.Boolean,
    reason: Schema.optionalKey(Schema.String),
    missingScope: Schema.optionalKey(Schema.String),
    manageAt: Schema.String,
    mine: Schema.Boolean,
});

/** 맺는 자리로 가는 길. 세울 수 없으면 `undefined` 다 */
const placeOf = (manageAt: string, appId: string): { readonly href: string; readonly label: string } | undefined =>
{
    if (manageAt === "me")
    {
        return { href: paths.installedApp(appId), label: "커넥터 열기" };
    }

    if (manageAt === "org")
    {
        return { href: paths.myApps(), label: "설치한 앱 열기" };
    }

    const team = /^team:(.+)$/.exec(manageAt)?.[1];
    const project = /^project:(.+)$/.exec(manageAt)?.[1];

    if (team !== undefined)
    {
        return { href: paths.team(team), label: "팀 채널 열기" };
    }

    return project === undefined ? undefined : { href: `${paths.project(project)}?${CONNECTIONS_PARAM}=1`, label: "프로젝트 연결 열기" };
};

export function WidgetConnection({ appId, sessionId }: { readonly appId: string; readonly sessionId: string | undefined })
{
    const [seen, setSeen] = useState<typeof Seen.Type | null | undefined>(null);

    useEffect(() =>
    {
        if (sessionId !== undefined)
        {
            void read(Seen, paths.sessionConnectionApi(appId, sessionId)).then(setSeen);
        }
    }, [appId, sessionId]);

    if (sessionId === undefined)
    {
        return <Button variant="outline" size="sm" render={<Link href={paths.installedApp(appId)} />}>커넥터 열기</Button>;
    }

    const copy = seen === null || seen === undefined ? undefined : connectionCopy({ ...seen, manageable: false });

    if (seen === null || seen === undefined || copy === undefined)
    {
        return null;
    }

    const found = seen.mine ? placeOf(seen.manageAt, appId) : undefined;
    const place = found === undefined || seen.state !== "connected" || seen.missingScope === undefined ? found : { ...found, label: CONNECTION_LABELS.stepUp };

    return (
        <span data-slot="app-connection" className="flex flex-wrap items-center gap-2">
            <Badge variant={copy.tone}>{copy.badge}</Badge>
            {copy.note === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{copy.note}</span>}
            {place === undefined ? null : <Button variant="outline" size="sm" nativeButton={false} render={<Link href={place.href} />}>{place.label}</Button>}
        </span>
    );
}
