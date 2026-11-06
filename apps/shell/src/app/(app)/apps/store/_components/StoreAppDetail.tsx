"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Schema } from "effect";

import { AppPermission, consentItems } from "@os-playground/apps";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";

import { AppConnection } from "@/components/apps/AppConnection";
import { AppConsent, ShareConversations, toggled } from "@/components/apps/AppConsent";
import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { logoSrc, StoreAppView } from "@/lib/store";

/**
 * 스토어의 앱 하나(7c-4). 무엇을 하는지 · 만든 이 · 해 볼 말 · 청하는 권한 · 스킬을 보이고, 동의를 지나 설치한다. 설치했으면 연결과 「앱 열기」가
 * 서고, 새 판이 권한을 더 청하면 「업데이트」가 그 권한의 동의를 다시 묻는다.
 *
 * ⚠ 주소의 `?then=open` 이 있으면(딥링크로 왔으면) 설치한 뒤 「앱 열기」로 이어 간다.
 */
const Installed = Schema.Struct({ appId: Schema.String });

const isPermission = Schema.is(AppPermission);

const permissionsOf = (row: StoreAppView): ReadonlyArray<AppPermission> => row.read.permissions.filter(isPermission);

function Install({ row, onDone }: { readonly row: StoreAppView; readonly onDone: () => void })
{
    const requested = permissionsOf(row);
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set(requested));
    const [share, setShare] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const updating = row.installed?.outdated === true;

    const install = (): void =>
    {
        setSaving(true);
        setError(null);
        void send(Installed, paths.storeAppApi(row.listing.slug), json("POST", { granted: [...chosen], ...(updating ? {} : { shareConversations: share }) })).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onDone();

            if (new URLSearchParams(window.location.search).get("then") === "open")
            {
                window.location.assign(paths.openApp(row.listing.slug));
            }
        });
    };

    return (
        <section aria-label="설치" className="flex flex-col gap-4">
            {updating
                ? <p className="text-[length:var(--ui-text-sm)]">새 판이 나왔어요.{row.installed !== undefined && row.installed.addedPermissions.length > 0 ? " 새로 청하는 권한을 허용하면 바뀌어요." : ""}</p>
                : null}
            {requested.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 앱은 우리 쪽 권한을 청하지 않아요.</p>
                : <AppConsent items={consentItems({ permissions: requested }, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
            {updating ? null : <ShareConversations checked={share} disabled={saving} onChange={setShare} />}
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
            <div><Button disabled={saving} onClick={install}>{updating ? "업데이트" : "조직에 설치"}</Button></div>
        </section>
    );
}

export function StoreAppDetail({ params }: { readonly params: Promise<{ slug: string }> })
{
    const { slug } = use(params);
    const [row, setRow] = useState<StoreAppView | undefined | null>(null);

    const load = useCallback((): void =>
    {
        void read(StoreAppView, paths.storeAppApi(slug)).then(setRow);
    }, [slug]);

    useEffect(load, [load]);

    if (row === null)
    {
        return null;
    }

    if (row === undefined)
    {
        return <ScreenFrame title="앱"><p role="alert" className="text-destructive">스토어에서 앱을 찾지 못했어요.</p></ScreenFrame>;
    }

    const { read: app } = row;

    return (
        <ScreenFrame title={app.displayName}>
            <div className="-mt-3 flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                <LogoTile name={app.displayName} src={logoSrc(row.logo)} />
                <span>{row.publisherName}</span>
                <span aria-hidden>·</span>
                <span>판 {app.version}</span>
                <span aria-hidden>·</span>
                <span>설치 {row.installs}곳</span>
                {row.installed === undefined ? null : row.installed.outdated ? <Badge variant="outline">업데이트 있음</Badge> : <Badge variant="secondary">설치됨</Badge>}
            </div>
            {app.description === undefined ? null : <p>{app.description}</p>}
            {app.longDescription === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{app.longDescription}</p>}
            {row.installed !== undefined && !row.installed.outdated
                ? (
                    <section aria-label="연결" className="flex flex-col gap-3">
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 조직에 설치했어요.</p>
                        <AppConnection appId={row.listing.slug} appName={app.displayName} />
                        <div className="flex gap-2">
                            <Button nativeButton={false} render={<Link href={paths.openApp(row.listing.slug)} />}>앱 열기</Button>
                            <Button variant="ghost" nativeButton={false} render={<Link href={paths.apps()} />}>설치한 앱에서 보기</Button>
                        </div>
                    </section>
                )
                : <Install row={row} onDone={load} />}
            {app.prompts.length === 0
                ? null
                : (
                    <section aria-label="해 볼 말" className="flex flex-col gap-2">
                        <h2 className="font-medium">해 볼 말</h2>
                        <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">{app.prompts.map((prompt) => <li key={prompt}>「{prompt}」</li>)}</ul>
                    </section>
                )}
            {app.skills.length === 0
                ? null
                : (
                    <section aria-label="스킬" className="flex flex-col gap-2">
                        <h2 className="font-medium">스킬</h2>
                        <ul className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">{app.skills.map((skill) => <li key={skill.name}><span className="font-medium">{skill.name}</span> <span className="text-muted-foreground">{skill.description}</span></li>)}</ul>
                    </section>
                )}
            <Card className="gap-2 px-4 py-4 text-[length:var(--ui-text-sm)]">
                <span className="text-muted-foreground">서버 주소</span>
                <code className="break-all">{app.server.url}</code>
                {app.privacyPolicyUrl === undefined ? null : <a href={app.privacyPolicyUrl} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">처리방침</a>}
                {app.supportEmail === undefined ? null : <span>지원 {app.supportEmail}</span>}
            </Card>
        </ScreenFrame>
    );
}
