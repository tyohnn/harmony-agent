"use client";

import { useCallback, useEffect, useState } from "react";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";

import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";

import { callbackResult, CONNECTION_LABELS, connectionCopy, returnPath, type ConnectionInfo } from "./connection";

/**
 * 앱 하나의 OAuth 연결(7b-2). 연결 상태의 배지와 「연결하기」 · 「다시 연결하기」 · 「연결 끊기」 단추 하나. 앱 목록(`/apps`)과 대화 안의
 * 앱 화면이 띄우지 못한 자리에 끼워 쓴다.
 *
 * ⚠ 「연결하기」는 사람의 브라우저를 인가 서버로 보낸다. 동의하면 콜백을 지나 지금 주소로 돌아오고, 주소에 `app-connect` 가 붙는다.
 * ⚠ 토큰은 이 화면에 오지 않는다. 창구는 상태와 까닭만 돌려준다.
 * ⚠ 지켜지지 않는 앱이면 아무것도 그리지 않는다.
 * ⚠ **연결은 주인(`holder`) 하나의 것이다.** 앱 목록의 카드는 조직 전체 연결(`org`), 앱 › 내 연결은 내 연결(`me`), 팀 설정은 그 채널이 쓰는
 *    연결이다. 그 연결을 맺고 끊을 수 없는 사람에게는 배지만 선다.
 */
const Info = Schema.Struct({
    state: Schema.Literals(["not-connected", "connected", "needs-reconnect"]),
    protected: Schema.Boolean,
    reason: Schema.optionalKey(Schema.String),
    manageable: Schema.optionalKey(Schema.Boolean),
    account: Schema.optionalKey(Schema.Struct({ id: Schema.String, label: Schema.String })),
});

const Started = Schema.Struct({ authorizationUrl: Schema.String });

export function AppConnection({ appId, appName, holder, initial, label }: {
    readonly appId: string;
    /** 앱이 여럿 선 화면에서 단추를 가리려고 단추의 이름 앞에 붙인다 */
    readonly appName?: string;
    /** 어느 연결인가. `me` · `org` · `team:<번호>` · `project:<번호>`. 비우면 조직 전체 연결이다 */
    readonly holder?: string;
    /** 목록이 이미 읽은 상태. 있으면 처음에 다시 읽지 않는다 */
    readonly initial?: ConnectionInfo;
    /** 배지 앞에 세울 누구의 연결인지(「조직 전체」) */
    readonly label?: string;
})
{
    const [info, setInfo] = useState<ConnectionInfo | null | undefined>(initial ?? null);
    const [callback, setCallback] = useState<string | undefined>(undefined);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback((): void =>
    {
        void read(Info, paths.appConnectionApi(appId, holder)).then(setInfo);
    }, [appId, holder]);
    const preloaded = initial !== undefined;

    useEffect(() =>
    {
        setCallback(callbackResult(window.location.search, appId));

        if (!preloaded)
        {
            load();
        }
    }, [appId, load, preloaded]);

    if (info === null)
    {
        return null;
    }

    if (info === undefined)
    {
        return <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{CONNECTION_LABELS.loadFailed}</p>;
    }

    const copy = connectionCopy(info, callback);

    if (copy === undefined)
    {
        return null;
    }

    const act = (): void =>
    {
        setBusy(true);
        setError(null);

        if (copy.action === "disconnect")
        {
            void fetch(paths.appConnectionApi(appId, holder), { method: "DELETE" }).then(() =>
            {
                setBusy(false);
                setCallback(undefined);
                load();
            });

            return;
        }

        void send(Started, paths.appConnectionApi(appId), json("POST", { returnTo: returnPath(window.location.pathname, window.location.search), ...(holder === undefined ? {} : { holder }) })).then((started) =>
        {
            if (started.ok)
            {
                window.location.assign(started.value.authorizationUrl);

                return;
            }

            setBusy(false);
            setError(started.error);
        });
    };

    return (
        <span data-slot="app-connection" className="flex flex-wrap items-center gap-2">
            {label === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{label}</span>}
            <Badge variant={copy.tone}>{copy.badge}</Badge>
            {copy.note === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{copy.note}</span>}
            {copy.actionLabel === undefined
                ? null
                : <Button variant={copy.action === "disconnect" ? "ghost" : "outline"} size="sm" disabled={busy} {...(appName === undefined ? {} : { "aria-label": `${appName} ${copy.actionLabel}` })} onClick={act}>{copy.actionLabel}</Button>}
            {error === null ? null : <span role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{error}</span>}
        </span>
    );
}
