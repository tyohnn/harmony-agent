"use client";

import { useEffect, useState } from "react";
import { Schema } from "effect";

import { APP_APIS, AppManifest, AppPermission, type ConsentItem } from "@os-playground/apps";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { callLabel, outcomeLabel, wallTimeOf } from "@/lib/appAccess";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";

import { AppConsent, ShareConversations, toggled } from "./AppConsent";

/**
 * 설치한 앱의 권한(9단계). 지금 허용한 권한을 켜고 끄고, 그 앱이 최근에 한 일을 본다.
 *
 * ⚠ 저장하면 그 자리에서 듣는다. 앱이 이미 받은 열쇠로 부른 다음 요청부터 거둔 권한은 막힌다.
 * ⚠ 앱이 한 일은 최근 5줄이다. 내용 없이 무엇을 했는지와 결과만 적는다. 권한이 많은 앱도 저장 단추가 보이게 대화 상자가 스크롤한다.
 */
const Item = Schema.Struct({ permission: AppPermission, title: Schema.String, description: Schema.String, granted: Schema.Boolean });

const Consent = Schema.Struct({ app: AppManifest, granted: Schema.Array(AppPermission), items: Schema.Array(Item), recorded: Schema.Boolean, shareConversations: Schema.Boolean, shareable: Schema.Boolean });

const Call = Schema.Struct({
    id: Schema.String,
    api: Schema.Literals([...APP_APIS, "conversation.read", "widget.tool"]),
    status: Schema.Number,
    detail: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    at: Schema.String,
});

const RECENT = 5;

export function AppPermissionsDialog({ appId, open, onOpenChange, onSaved }: {
    readonly appId: string;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly onSaved: () => void;
})
{
    const [items, setItems] = useState<ReadonlyArray<ConsentItem> | undefined | null>(null);
    const [name, setName] = useState("");
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set());
    const [share, setShare] = useState<boolean | undefined>(undefined);
    const [calls, setCalls] = useState<ReadonlyArray<typeof Call.Type>>([]);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        void read(Consent, paths.appGrantsApi(appId)).then((consent) =>
        {
            setItems(consent?.items);
            setName(consent?.app.name ?? "");
            setChosen(new Set(consent?.granted ?? []));
            setShare(consent?.shareable === true ? consent.shareConversations : undefined);
        });
        void read(Schema.Array(Call), paths.appCallsApi(appId)).then((found) => setCalls((found ?? []).slice(0, RECENT)));
    }, [appId, open]);

    const save = (): void =>
    {
        setSaving(true);
        setError(null);
        void send(Schema.Unknown, paths.appGrantsApi(appId), json("PUT", { permissions: [...chosen], ...(share === undefined ? {} : { shareConversations: share }) })).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onOpenChange(false);
            onSaved();
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
                <DialogHeader><DialogTitle>{name === "" ? "권한" : `${name} 권한`}</DialogTitle></DialogHeader>
                {items === null
                    ? null
                    : items === undefined
                        ? <p role="alert" className="text-destructive">권한을 읽지 못했어요. 다시 열어 주세요.</p>
                        : <AppConsent items={items} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
                {share === undefined ? null : <ShareConversations checked={share} disabled={saving} onChange={setShare} />}
                {calls.length === 0
                    ? null
                    : (
                        <section aria-label="최근에 한 일" className="flex flex-col gap-2">
                            <h3 className="text-[length:var(--ui-text-sm)] font-medium">최근에 한 일</h3>
                            <ul className="flex flex-col rounded-md bg-muted/40 py-1 text-[length:var(--ui-text-sm)]">
                                {calls.map((call) => (
                                    <li key={call.id} className="flex items-center gap-3 px-3 py-1.5">
                                        <span className="min-w-0 flex-1 truncate">{callLabel(call.api, call.detail)}</span>
                                        <Badge variant={outcomeLabel(call.status, call.detail) === "허용" ? "outline" : "destructive"}>{outcomeLabel(call.status, call.detail)}</Badge>
                                        <span className="shrink-0 text-muted-foreground">{wallTimeOf(call.at)}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                    <Button disabled={saving || items === null || items === undefined} onClick={save}>저장하기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
