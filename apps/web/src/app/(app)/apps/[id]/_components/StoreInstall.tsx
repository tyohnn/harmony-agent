"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { AppPermission, consentItems } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { AppConsent, ShareConversations, toggled } from "@/components/apps/AppConsent";
import { ErrorText } from "@/components/screen/ErrorText";
import { installStoreAppAction } from "@/app/(app)/_lib/appActions";
import { paths } from "@/lib/paths";
import type { StoreAppView } from "@/lib/store";
import { startConnection } from "@/components/apps/AppConnection";

import { storeConnectsOnAdd } from "../_lib/appDetail";

/**
 * 스토어 앱의 「추가」 · 「업데이트」 창(7c-4, 2026-11-17 에 권한 탭의 동의를 머리의 「추가」 창으로 옮겼다). 요청하는 권한마다의 동의와 「개발자에게 세션 보여 주기」(기본 꺼짐)다.
 *
 * ⚠ 켠 권한만 허용해 설치한다. 업데이트는 새 권한이 있으면 먼저 알리고, 대화 공유는 처음 설치할 때만 묻는다.
 * ⚠ 주소의 `?then=open` 이 있으면(딥링크로 왔으면) 설치한 뒤 「앱 열기」로 이어 가므로 서버가 다시 그리지 않는다.
 * ⚠ 처음 추가하면 서버가 실어 준 인증(`row.auth`, 이은 커넥터의 스캔)이 로그인일 때만 곧바로 로그인으로 간다(`storeConnectsOnAdd`). 모르면 가지 않는다.
 */
const isPermission = Schema.is(AppPermission);

export const permissionsOf = (row: StoreAppView): ReadonlyArray<AppPermission> => row.read.permissions.filter(isPermission);

export function StoreAddDialog({ row, open, onOpenChange }: { readonly row: StoreAppView; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const requested = permissionsOf(row);
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set(requested));
    const [share, setShare] = useState(false);
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const updating = row.installed?.outdated === true;
    const name = row.read.displayName;

    const install = (): void =>
    {
        const opening = new URLSearchParams(window.location.search).get("then") === "open";

        setError(null);
        startTransition(async () =>
        {
            const sent = await installStoreAppAction(row.listing.slug, [...chosen], updating ? undefined : share, opening);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            onOpenChange(false);

            if (opening)
            {
                router.push(paths.openApp(row.listing.slug));

                return;
            }

            // ⚠ 처음 추가하면 실물 Claude 처럼 곧바로 그 앱 서버의 로그인으로 간다. 로그인으로 잇는 서버인지는 서버가 미리 알려 준다
            if (!updating && storeConnectsOnAdd(row.auth))
            {
                void startConnection(row.listing.slug);
            }
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{updating ? `${name} 업데이트` : `${name} 추가`}</DialogTitle>
                    <DialogDescription>{updating && (row.installed?.addedPermissions.length ?? 0) > 0 ? "새 권한이 있어요. 허용하면 업데이트할 수 있어요." : "켠 권한만 이 앱에 허용해요."}</DialogDescription>
                </DialogHeader>
                {requested.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">요청하는 권한이 없어요.</p>
                    : <AppConsent items={consentItems({ permissions: requested }, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
                {updating ? null : <ShareConversations checked={share} disabled={saving} onChange={setShare} />}
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                    <Button disabled={saving} onClick={install}>{updating ? "업데이트하기" : "추가"}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
