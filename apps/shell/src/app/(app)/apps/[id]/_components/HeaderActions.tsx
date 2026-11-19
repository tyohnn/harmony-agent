"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Archive, Check, ExternalLink, MoreActions, Share, Trash } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { removeAppAction } from "@/app/(app)/_lib/appActions";
import { addOrgAppAction } from "@/app/(app)/_lib/orgAppActions";
import { addStoreSkillAction } from "@/app/(app)/_lib/skillActions";
import { paths } from "@/lib/paths";

import { ArchiveOrgAppDialog } from "../../_components/OrgAppDialogs";
import { skillEntryPath } from "../_lib/appDetail";
import type { AppDetail } from "../_lib/loadAppDetail";

import { afterAdd, ConnectorAddDialog, needsForm, useInstaller } from "./ConnectorInstall";
import { StoreAddDialog } from "./StoreInstall";

/**
 * 앱 상세 머리의 오른쪽(2026-11-17, 실물 Claude 의 플러그인 머리).
 *
 * - 추가하기 전: 공유(링크 복사) 아이콘과 주된 단추 「추가」. 스토어 앱은 권한 동의 창, 주소 칸을 받는 커넥터는 그 칸의 창을 열고, 받을 것이 없는 커넥터 · 독립 스킬은 곧바로 추가한다.
 * - 추가한 뒤: 회색 「✓ 추가됨」 글(단추가 아니다) · 공유 아이콘 · `···`(앱 열기 · 삭제, 조직 앱은 보관). 새 버전을 기다리는 스토어 앱은 「업데이트」가 함께 선다.
 * - 「추가됨」은 내 상태다(2026-11-18). 앱은 사람마다 추가해서, 같은 조직의 다른 사람이 추가했어도 내가 추가하지 않았으면 「추가」가 선다.
 *
 * ⚠ 「다른 계정 연결」은 머리가 아니라 커넥터 줄의 `···` 에 선다. 삭제 · 보관은 확인 창을 거친다.
 */
function ShareButton({ id }: { readonly id: string })
{
    return (
        <Button variant="ghost" size="icon" aria-label="링크 복사" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}${paths.app(id)}`).catch(() => undefined)}>
            <Share aria-hidden />
        </Button>
    );
}

function AddedMark()
{
    return <span className="flex items-center gap-1 px-2 text-[length:var(--ui-text-sm)] text-muted-foreground"><Check className="size-4" aria-hidden />추가됨</span>;
}

function MoreMenu({ name, children }: { readonly name: string; readonly children: ReactNode })
{
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`${name} 앱 메뉴`} />}><MoreActions aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">{children}</DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 삭제의 확인 창. 확인하면 `ids` 의 설치를 모두 삭제하고(커넥터는 연결마다 설치다) 「앱」으로 간다 */
function RemoveDialog({ name, ids, open, onOpenChange, onProblem }: { readonly name: string; readonly ids: ReadonlyArray<string>; readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly onProblem: (problem: string) => void })
{
    const router = useRouter();
    const [, startTransition] = useTransition();

    return (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{`「${name}」 앱을 삭제할까요?`}</AlertDialogTitle>
                    <AlertDialogDescription>내 앱에서 빠지고 내 연결도 끊겨요. 다른 사람이 추가한 앱은 그대로예요.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>닫기</AlertDialogCancel>
                    <AlertDialogAction
                        variant="destructive"
                        onClick={() =>
                        {
                            onOpenChange(false);
                            startTransition(async () =>
                            {
                                for (const id of ids)
                                {
                                    const sent = await removeAppAction(id, true);

                                    // ⚠ 그사이 다른 창에서 삭제했으면(404) 지나간다
                                    if (!sent.ok && sent.status !== 404)
                                    {
                                        onProblem(sent.error);

                                        return;
                                    }
                                }

                                router.push(paths.apps());
                            });
                        }}
                    >
                        삭제하기
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** 추가한 앱의 오른쪽: 「✓ 추가됨」 · 공유 · `···`(앱 열기 · 그 밖의 항목 · 삭제) */
function AddedActions({ id, name, openId, removeIds, items, before }: {
    readonly id: string;
    readonly name: string;
    /** 「앱 열기」가 열 앱 번호. 열 수 없는 앱이면 없다 */
    readonly openId?: string | undefined;
    /** 삭제할 설치. 없으면 삭제가 서지 않는다 */
    readonly removeIds?: ReadonlyArray<string>;
    readonly items?: ReactNode;
    /** 「✓ 추가됨」 앞에 서는 단추(업데이트) */
    readonly before?: ReactNode;
})
{
    const router = useRouter();
    const [removing, setRemoving] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const removable = removeIds !== undefined && removeIds.length > 0;

    return (
        <>
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            {before}
            <AddedMark />
            <ShareButton id={id} />
            {openId === undefined && items === undefined && !removable
                ? null
                : (
                    <MoreMenu name={name}>
                        {openId === undefined ? null : <DropdownMenuItem onClick={() => router.push(paths.openApp(openId))}>앱 열기</DropdownMenuItem>}
                        {items}
                        {removable
                            ? (
                                <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}><Trash aria-hidden />삭제</DropdownMenuItem>
                                </>
                            )
                            : null}
                    </MoreMenu>
                )}
            {removable ? <RemoveDialog name={name} ids={removeIds} open={removing} onOpenChange={setRemoving} onProblem={setProblem} /> : null}
        </>
    );
}

function StoreActions({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "store" }> })
{
    const { row } = detail.page;
    const [adding, setAdding] = useState(false);
    const dialog = <StoreAddDialog row={row} open={adding} onOpenChange={setAdding} />;

    if (row.installed === undefined)
    {
        return <><ShareButton id={detail.id} /><Button onClick={() => setAdding(true)}>추가</Button>{dialog}</>;
    }

    return (
        <>
            <AddedActions
                id={detail.id}
                name={row.read.displayName}
                openId={row.listing.slug}
                removeIds={[row.listing.slug]}
                before={row.installed.outdated ? <Button variant="outline" onClick={() => setAdding(true)}>업데이트</Button> : undefined}
            />
            {dialog}
        </>
    );
}

function ConnectorActions({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "connector" }> })
{
    const { row } = detail.page;
    const installer = useInstaller(row);
    const [adding, setAdding] = useState(false);
    const [first] = row.connections;

    if (!row.installed)
    {
        return (
            <>
                {installer.error === null ? null : <ErrorText size="sm">{installer.error}</ErrorText>}
                <ShareButton id={detail.id} />
                <Button disabled={installer.saving} onClick={() => (needsForm(row) ? setAdding(true) : installer.install(undefined, (appId) => afterAdd(row, appId)))}>추가</Button>
                <ConnectorAddDialog row={row} open={adding} onOpenChange={setAdding} />
            </>
        );
    }

    return (
        <AddedActions
            id={detail.id}
            name={row.connector.name}
            openId={first?.appId}
            removeIds={row.connections.map((connection) => connection.appId)}
            items={row.connector.docsUrl === undefined ? undefined : <DropdownMenuItem onClick={() => window.open(row.connector.docsUrl, "_blank", "noreferrer")}><ExternalLink aria-hidden />서비스 문서</DropdownMenuItem>}
        />
    );
}

function OrgActions({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "org" }> })
{
    const router = useRouter();
    const app = detail.page.detail;
    const [archiving, setArchiving] = useState<{ readonly id: string; readonly name: string } | null>(null);
    const [adding, startTransition] = useTransition();
    const [problem, setProblem] = useState<string | null>(null);
    const archive = app.archived || !app.canArchive ? undefined : <DropdownMenuItem variant="destructive" onClick={() => setArchiving({ id: app.id, name: app.name })}><Archive aria-hidden />보관</DropdownMenuItem>;

    // ⚠ 조직 앱도 사람마다 추가한다(2026-11-18). 내가 추가하지 않았으면 「추가」가 서고, 보관은 추가와 상관없이 `···` 에 선다
    if (!app.added && !app.archived)
    {
        const add = (): void =>
        {
            setProblem(null);
            startTransition(async () =>
            {
                const sent = await addOrgAppAction(app.id);

                if (!sent.ok)
                {
                    setProblem(sent.error);
                }
            });
        };

        return (
            <>
                {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
                <ShareButton id={detail.id} />
                {archive === undefined ? null : <MoreMenu name={app.name}>{archive}</MoreMenu>}
                <Button disabled={adding} onClick={add}>추가</Button>
                <ArchiveOrgAppDialog target={archiving} onClose={() => setArchiving(null)} onArchived={() => router.push(paths.apps())} />
            </>
        );
    }

    return (
        <>
            <AddedActions
                id={detail.id}
                name={app.name}
                openId={app.connected ? app.id : undefined}
                {...(app.added ? { removeIds: [app.id] } : {})}
                items={archive}
            />
            <ArchiveOrgAppDialog target={archiving} onClose={() => setArchiving(null)} onArchived={() => router.push(paths.apps())} />
        </>
    );
}

function StandaloneActions({ detail }: { readonly detail: Extract<AppDetail, { readonly kind: "standalone" }> })
{
    const router = useRouter();
    const [adding, startTransition] = useTransition();
    const [problem, setProblem] = useState<string | null>(null);
    const { row } = detail;

    if (row.added)
    {
        return <AddedActions id={detail.id} name={row.name} />;
    }

    const add = (): void =>
    {
        setProblem(null);
        startTransition(async () =>
        {
            const sent = await addStoreSkillAction(row.id);

            if (sent.ok)
            {
                router.push(paths.appFiles(sent.value.appId, skillEntryPath(row.name)));
            }
            else
            {
                setProblem(sent.error);
            }
        });
    };

    return (
        <>
            {problem === null ? null : <ErrorText size="sm">{problem}</ErrorText>}
            <ShareButton id={detail.id} />
            <Button disabled={adding} onClick={add}>추가</Button>
        </>
    );
}

export function HeaderActions({ detail }: { readonly detail: AppDetail })
{
    switch (detail.kind)
    {
        case "store":
            return <StoreActions detail={detail} />;
        case "connector":
            return <ConnectorActions detail={detail} />;
        case "org":
            return <OrgActions detail={detail} />;
        case "installed":
            return <AddedActions id={detail.id} name={detail.page.app.name} openId={detail.page.app.id} removeIds={[detail.page.app.id]} />;
        case "standalone":
            return <StandaloneActions detail={detail} />;
        default:
            return null;
    }
}
