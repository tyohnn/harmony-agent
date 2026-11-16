"use client";

import { useState, useTransition, type ReactNode } from "react";

import { AppManifest, type AppPermission, consentItems, decodeManifest, PERMISSION_COPY } from "@os-playground/apps";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Blocks, ChevronDown, MoreActions, Plus, Search, Trash } from "@os-playground/ui/icons";

import { AppConnection } from "@/components/apps/AppConnection";
import type { ConnectionInfo } from "@/components/apps/connection";
import { AppConsent, toggled } from "@/components/apps/AppConsent";
import { AppPermissionsDialog } from "@/components/apps/AppPermissionsDialog";
import { AppSkillList } from "@/components/apps/AppSkillList";
import { LogoTile } from "@/components/apps/LogoTile";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { installAppAction, removeAppAction } from "@/app/(app)/_lib/appActions";
import { ErrorText } from "@/components/screen/ErrorText";
import type { InstalledApp } from "@/lib/installedApps";
import { AppSkillView, logoSrc } from "@/lib/store";

import type { InstalledAppRow } from "../_lib/loadApps";

import { rowSubtitle } from "./appMeta";

/**
 * 앱 › 설치한 앱. 7단계의 앱(MCP 서버 + 번호만 실은 웹훅 + 읽기 API)을 매니페스트로 설치하고, 설치한 앱을 보고 삭제한다.
 *
 * ⚠ 설치는 매니페스트 JSON 을 그대로 받는다. 같은 번호로 다시 설치하면 매니페스트를 바꾼다.
 * ⚠ **설치는 두 걸음이다**(9단계). 매니페스트를 읽은 뒤 앱이 청한 권한마다 켜고 끄는 동의(`AppConsent`)를 보이고, 켠 것만 허용해
 *    설치한다. 설치한 앱의 「권한」에서 언제든 고치고, 거둔 권한은 그 자리에서 막힌다.
 * ⚠ 목록은 줄이다(아이콘 · 이름 · 회색 설명 · 연결 · `···`). 권한 고치기와 삭제는 `···` 메뉴에 있고, 삭제는 구분선 아래 맨 끝에 빨간 글로 선다.
 * ⚠ 화면이 말을 보내거나 문맥을 붙이는 일은 권한이 아니다(`packages/apps/src/manifest.ts`).
 * ⚠ 앱에 든 스킬은 카드 아래에 **읽기 전용**으로 선다. 앱 개발자만 고치고, 조직이 고치는 스킬은 사이드바의 「스킬」(독립 스킬)이다.
 * ⚠ **목록과 줄마다의 연결은 서버가 함께 읽어 넘긴다**(`apps/_lib/loadApps.ts`). 설치 · 삭제는 Server Action 이고 끝나면 서버가 다시 그린다(2026-11-12).
 */
const EXAMPLE = JSON.stringify({ id: "my-app", name: "내 앱", server: { url: "https://example.com/mcp" }, permissions: ["conversation.read"] }, null, 4);

function InstallDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();
    const [manifest, setManifest] = useState<{ readonly raw: unknown; readonly app: AppManifest } | null>(null);
    const [chosen, setChosen] = useState<ReadonlySet<AppPermission>>(new Set());

    const close = (next: boolean): void =>
    {
        if (!next)
        {
            setManifest(null);
            setError(null);
        }

        onOpenChange(next);
    };

    const review = (): void =>
    {
        let body: unknown;

        try
        {
            body = JSON.parse(text);
        }
        catch
        {
            setError("JSON 형식을 확인해 주세요.");

            return;
        }

        const decoded = decodeManifest(body);

        if (!decoded.ok)
        {
            setError(decoded.reason);

            return;
        }

        setError(null);
        setManifest({ raw: body, app: decoded.manifest });
        setChosen(new Set(decoded.manifest.permissions));
    };

    const install = (): void =>
    {
        if (manifest === null)
        {
            return;
        }

        setError(null);
        startTransition(async () =>
        {
            const sent = await installAppAction(manifest.raw, [...chosen]);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setText("");
            close(false);
        });
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>{manifest === null ? "앱 설치" : `${manifest.app.name}에 허용할 권한`}</DialogTitle></DialogHeader>
                {manifest === null
                    ? (
                        <Field>
                            <FieldLabel htmlFor="app-manifest">매니페스트</FieldLabel>
                            <Textarea id="app-manifest" rows={10} className="font-mono text-[length:var(--ui-text-sm)]" placeholder={EXAMPLE} value={text} onChange={(event) => setText(event.target.value)} />
                            <FieldDescription>앱이 알려 준 JSON을 붙여 넣어 주세요.</FieldDescription>
                        </Field>
                    )
                    : <AppConsent items={consentItems(manifest.app, undefined, "install")} chosen={chosen} disabled={saving} onToggle={(permission, on) => setChosen((current) => toggled(current, permission, on))} />}
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    {manifest === null
                        ? <Button variant="ghost" onClick={() => close(false)}>닫기</Button>
                        : <Button variant="ghost" onClick={() => setManifest(null)}>뒤로</Button>}
                    {manifest === null
                        ? <Button disabled={text.trim() === ""} onClick={review}>다음</Button>
                        : <Button disabled={saving} onClick={install}>설치하기</Button>}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

/** 앱에 든 스킬. 앱 개발자가 패키지에 넣은 것이라 고치는 단추 없이 이름과 설명만 보인다 */
function AppSkills({ skills }: { readonly skills: ReadonlyArray<AppSkillView> })
{
    return (
        <section aria-label="앱의 스킬" className="flex flex-col gap-1 pt-1 text-[length:var(--ui-text-sm)]">
            <span className="text-muted-foreground">앱 개발자만 고칠 수 있어요.</span>
            <AppSkillList skills={skills} />
        </section>
    );
}

/** 설치한 앱의 줄 하나. 오른쪽에 조직 전체 연결과 `···` 메뉴(권한 · 삭제)가 서고, 든 스킬은 줄 밑에 접어 둔다 */
function AppRow({ app, connection, onManage, onRemove }: { readonly app: InstalledApp; readonly connection: ConnectionInfo | undefined; readonly onManage: () => void; readonly onRemove: () => void })
{
    return (
        <li data-app={app.id} className="flex flex-col gap-2 border-b py-3 last:border-b-0">
            <div className="flex items-center gap-3">
                <LogoTile name={app.name} src={logoSrc(app.logo)} />
                <span className="flex min-w-0 flex-col">
                    <span className="font-medium">{app.name}</span>
                    <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{rowSubtitle({ description: app.description, fallback: app.server.url })}</span>
                    {app.granted.length === 0
                        ? null
                        : <span aria-label="허용한 권한" className="mt-1 flex flex-wrap gap-1">{app.granted.map((permission) => <Badge key={permission} variant="outline">{PERMISSION_COPY[permission].title}</Badge>)}</span>}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1">
                    <AppConnection appId={app.id} appName={app.name} initial={connection} label="조직 전체" />
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`${app.name} 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-40">
                            <DropdownMenuItem onClick={onManage}>권한</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={onRemove}><Trash aria-hidden />삭제</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </span>
            </div>
            {app.skills === undefined || app.skills.length === 0
                ? null
                : (
                    <details className="pl-12 text-[length:var(--ui-text-sm)]">
                        <summary className="cursor-pointer text-muted-foreground">{`스킬 ${app.skills.length}`}</summary>
                        <AppSkills skills={app.skills} />
                    </details>
                )}
        </li>
    );
}

/**
 * 검색 오른쪽 끝의 「+ 추가」 메뉴(스킬 · 커넥터와 같은 자리 · 같은 모양)와 매니페스트로 앱을 설치하는 창.
 * 내 항목과 탐색의 머리가 같은 메뉴를 세워 두 보기 사이에서 줄이 밀리지 않는다. `onExplore` 는 탐색 밖에서만 준다.
 */
export function InstallAppButton({ onExplore }: { readonly onExplore?: () => void })
{
    const [installing, setInstalling] = useState(false);

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" />}><Plus data-icon="inline-start" aria-hidden />추가<ChevronDown data-icon="inline-end" aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    {onExplore === undefined ? null : <DropdownMenuItem onClick={onExplore}><Search aria-hidden />탐색에서 앱 찾기</DropdownMenuItem>}
                    <DropdownMenuItem onClick={() => setInstalling(true)}><Plus aria-hidden />매니페스트로 앱 설치</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <InstallDialog open={installing} onOpenChange={setInstalling} />
        </>
    );
}

export function AppsScreen({ toolbar, apps }: { readonly toolbar?: ReactNode; readonly apps: ReadonlyArray<InstalledAppRow> | undefined })
{
    const [installing, setInstalling] = useState(false);
    const [managing, setManaging] = useState<string | null>(null);
    const [removing, setRemoving] = useState<InstalledApp | null>(null);
    const [, startTransition] = useTransition();

    const remove = (target: InstalledApp): void =>
    {
        startTransition(async () =>
        {
            await removeAppAction(target.id, false);
        });
    };

    const install = <Button onClick={() => setInstalling(true)}><Plus data-icon="inline-start" aria-hidden />앱 설치</Button>;

    return (
        <ScreenFrame title="앱" toolbar={toolbar}>
            {apps === undefined
                ? <ErrorText>앱 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                : apps?.length === 0
                    ? <EmptyState media={<Blocks className="size-6" aria-hidden />} title="아직 설치한 앱이 없어요" action={install} />
                    : (
                        <ul aria-label="설치한 앱" data-reveal="" className="flex flex-col">
                            {apps.map(({ app, connection }) => <AppRow key={app.id} app={app} connection={connection} onManage={() => setManaging(app.id)} onRemove={() => setRemoving(app)} />)}
                        </ul>
                    )}
        <InstallDialog open={installing} onOpenChange={setInstalling} />
        {managing === null ? null : <AppPermissionsDialog appId={managing} open onOpenChange={(open) => setManaging(open ? managing : null)} />}
        <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{`「${removing?.name ?? ""}」 앱을 삭제할까요?`}</AlertDialogTitle>
                    <AlertDialogDescription>이 조직의 에이전트가 더는 이 앱을 쓰지 못해요.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>닫기</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        onClick={() =>
                        {
                            const target = removing;
                            setRemoving(null);
                            if (target !== null)
                            {
                                remove(target);
                            }
                        }}
                    >
                        삭제
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    </ScreenFrame>
);
}
