"use client";

import { useEffect, useState, useTransition } from "react";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Check } from "@os-playground/ui/icons";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { disconnectAppAction, saveAppKeyAction } from "@/app/(app)/_lib/connectionActions";
import { paths } from "@/lib/paths";
import { json, send } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";

import { callbackResult, CONNECTION_LABELS, connectionCopy, ConnectionInfoSchema, keyAction, returnPath, showsLogin, type ConnectionInfo } from "./connection";

/**
 * 앱 하나의 OAuth 연결(7b-2). 연결 상태의 배지와 「연결하기」 · 「다시 연결」 · 「연결 끊기」 단추 하나. 앱 목록(`/apps`)과 대화 안의
 * 앱 화면이 띄우지 못한 자리에 끼워 쓴다.
 *
 * ⚠ 「연결하기」는 사람의 브라우저를 인가 서버로 보낸다. 동의하면 콜백을 지나 지금 주소로 돌아오고, 주소에 `app-connect` 가 붙는다.
 * ⚠ 토큰은 이 화면에 오지 않는다. 창구는 상태와 이유만 돌려준다.
 * ⚠ 지켜지지 않는 앱이면 아무것도 그리지 않는다.
 * ⚠ **연결은 주인(`holder`) 하나의 것이다.** 앱 목록의 카드는 조직 전체 연결(`org`), 앱 › 내 연결은 내 연결(`me`), 팀 설정은 그 채널이 쓰는
 *    연결이다. 그 연결을 맺고 끊을 수 없는 사람에게는 배지만 선다.
 * ⚠ 범위가 모자란 도구가 있으면 연결됨 옆에 「권한 더 받기」가 선다. 「연결하기」와 같은 흐름이고, 커널이 받은 범위와 모자란 범위를 합쳐 청한다.
 * ⚠ 키를 받는 앱(7c-1)이면 「API 키 넣기」가 함께 서고, 키만 받는 앱이면 로그인 단추 없이 그것만 선다. 키는 저장한 뒤 화면에 다시 오지 않는다.
 * ⚠ **상태는 서버가 읽어 넘긴다**(`initial`). 이 조각은 상태를 읽지 않는다. 키 저장과 연결 끊기는 Server Action 이고(2026-11-12) 서버가 화면을 다시 그리면 새 상태가 온다.
 *    창을 연 뒤 읽는 목록(채널의 「연결」 창)이 끼우면 `onChanged` 로 그 목록이 다시 읽는다.
 */
export function KeyDialog({ appId, appName, open, onOpenChange, onSaved }: {
    readonly appId: string;
    readonly appName?: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly onSaved: () => void;
})
{
    const [key, setKey] = useState("");
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const save = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await saveAppKeyAction(appId, key);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setKey("");
            onOpenChange(false);
            onSaved();
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{appName === undefined ? CONNECTION_LABELS.key : `${appName} ${CONNECTION_LABELS.key}`}</DialogTitle>
                    <DialogDescription>{CONNECTION_LABELS.keyHint}</DialogDescription>
                </DialogHeader>
                <Field>
                    <FieldLabel htmlFor={`app-key-${appId}`}>{CONNECTION_LABELS.keyLabel}</FieldLabel>
                    <Input id={`app-key-${appId}`} type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} />
                </Field>
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>{CONNECTION_LABELS.cancel}</Button>
                    <Button disabled={saving || key.trim() === ""} onClick={save}>{CONNECTION_LABELS.saveKey}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

const Started = Schema.Struct({ authorizationUrl: Schema.String });

/**
 * 로그인(OAuth) 연결을 시작한다. 인가 서버로 브라우저를 보내고, 시작하지 못하면 이유의 글을 돌려준다.
 * 「앱」 목록 줄의 「연결하기」 · 「다시 연결」이 같은 흐름을 쓴다(`MyAppRows`).
 */
export const startConnection = async (appId: string, holder?: string): Promise<string | undefined> =>
{
    const started = await send(Started, paths.appConnectionApi(appId), json("POST", { returnTo: returnPath(window.location.pathname, window.location.search), ...(holder === undefined ? {} : { holder }) }));

    if (started.ok)
    {
        window.location.assign(started.value.authorizationUrl);

        return undefined;
    }

    return started.error;
};

export function AppConnection({ appId, appName, holder, initial, label, onChanged, bare }: {
    readonly appId: string;
    /** 앱이 여럿 선 화면에서 단추를 가리려고 단추의 이름 앞에 붙인다 */
    readonly appName?: string;
    /** 어느 연결인가. `me` · `org` · `team:<번호>` · `project:<번호>`. 비우면 조직 전체 연결이다 */
    readonly holder?: string;
    /** 서버(또는 목록)가 읽은 상태. 읽지 못했으면 `undefined` 이고 한 줄로 알린다 */
    readonly initial: ConnectionInfo | undefined;
    /** 배지 앞에 세울 누구의 연결인지(「조직 전체」) */
    readonly label?: string;
    /** 끊거나 키를 저장해 상태가 바뀐 뒤에 호출한다. 창을 연 뒤 읽는 목록이 다시 읽는다. 서버가 그린 화면은 액션이 다시 그려 필요 없다 */
    readonly onChanged?: () => void;
    /** 배지와 한 줄 없이 단추만 세운다. 상태를 제 글로 말하는 자리(상세의 상태 버전)가 쓴다 */
    readonly bare?: boolean;
})
{
    const info = initial;
    const [callback, setCallback] = useState<string | undefined>(undefined);
    const [authorizing, setAuthorizing] = useState(false);
    const [working, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const [keying, setKeying] = useState(false);
    const busy = authorizing || working;

    useEffect(() =>
    {
        setCallback(callbackResult(window.location.search, appId));
    }, [appId]);

    if (info === undefined)
    {
        return <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{CONNECTION_LABELS.loadFailed}</p>;
    }

    const copy = connectionCopy(info, callback);

    if (copy === undefined)
    {
        return null;
    }

    const keyLabel = keyAction(info);

    const authorize = (): void =>
    {
        setAuthorizing(true);
        setError(null);
        void startConnection(appId, holder).then((failed) =>
        {
            if (failed !== undefined)
            {
                setAuthorizing(false);
                setError(failed);
            }
        });
    };

    const act = (): void =>
    {
        if (copy.action !== "disconnect")
        {
            authorize();

            return;
        }

        setError(null);
        startTransition(async () =>
        {
            await disconnectAppAction(appId, holder);
            setCallback(undefined);
            onChanged?.();
        });
    };

    return (
        <span data-slot="app-connection" className="flex flex-wrap items-center gap-2">
            {label === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{label}</span>}
            {bare === true ? null : <Badge variant={copy.tone}>{copy.badge === CONNECTION_LABELS.connected ? <Check aria-hidden /> : null}{copy.badge}</Badge>}
            {bare === true || copy.note === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{copy.note}</span>}
            {copy.stepUpLabel === undefined
                ? null
                : <Button variant="outline" size="sm" disabled={busy} {...(appName === undefined ? {} : { "aria-label": `${appName} ${copy.stepUpLabel}` })} onClick={authorize}>{copy.stepUpLabel}</Button>}
            {copy.actionLabel === undefined || !showsLogin(info)
                ? null
                : <Button variant={copy.action === "disconnect" ? "ghost" : "outline"} size="sm" disabled={busy} {...(appName === undefined ? {} : { "aria-label": `${appName} ${copy.actionLabel}` })} onClick={act}>{copy.actionLabel}</Button>}
            {keyLabel === undefined
                ? null
                : <Button variant="outline" size="sm" disabled={busy} {...(appName === undefined ? {} : { "aria-label": `${appName} ${keyLabel}` })} onClick={() => setKeying(true)}>{keyLabel}</Button>}
            {keyLabel === undefined ? null : <KeyDialog appId={appId} {...(appName === undefined ? {} : { appName })} open={keying} onOpenChange={setKeying} onSaved={() => onChanged?.()} />}
            {error === null ? null : <span role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{error}</span>}
        </span>
    );
}
