"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";

import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

import { CONNECTION_LABELS, connectionCopy } from "./connection";

/**
 * 대화 안의 앱 화면이 프레임을 읽지 못한 자리. 그 세션의 턴이 실제로 싣는 연결의 상태와, 그 연결을 맺는 자리로 가는 길을 세운다.
 *
 * ⚠ **화면 안에서는 연결하지 않는다**(사람의 결정). 연결은 사람마다만이라(2026-11-18) 맺는 자리는 늘 그 앱 상세(`/apps/<번호>`)다.
 * ⚠ 그 세션의 실행 주체가 다른 사람이면(남의 DM 을 보는 소유자 · 남이 만든 프로젝트) 창구가 403 `view-only` 로 상태를 주지 않아 아무것도 그리지 않는다
 *    (보안 리뷰 2026-11-18). 그 연결은 그 사람만 보고 맺는다. 프레임의 실패 글이 보기만 할 수 있다고 알린다.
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

/** 맺는 자리로 가는 길. 늘 내 연결(그 앱 상세)이다 */
const placeOf = (manageAt: string, appId: string): { readonly href: string; readonly label: string } | undefined =>
    manageAt === "me" ? { href: paths.app(appId), label: "커넥터 열기" } : undefined;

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
        return <Button variant="outline" size="sm" render={<Link href={paths.app(appId)} />}>커넥터 열기</Button>;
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
