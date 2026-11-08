"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import type { Tone } from "@os-playground/blocks/tone";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@os-playground/ui/components/alert-dialog";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ChevronsUpDown, MoreHorizontal, RefreshCw, Send, Trash, TriangleAlert, Upload } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { paths } from "@/lib/paths";
import { SUBMISSION_STATUS, type VersionView } from "@/lib/store";

/**
 * 제출 화면의 머리. 앱의 얼굴(이름 · 한 줄 소개)과 세 상태(MCP 설정 · 심사 상태 · 게시), 그리고 도구 줄(버전 고르기 · 더 보기 ·
 * 새 버전 올리기 · 리뷰 정보 적기 · 심사 요청하기)을 둔다.
 */
interface Status
{
    readonly label: string;
    readonly value: string;
    readonly tone: Tone;
}

export function AppHeading({ name, description, statuses }: { readonly name: string; readonly description: string | undefined; readonly statuses: ReadonlyArray<Status> })
{
    return (
        <header className="flex flex-wrap items-center gap-6 px-6 pt-6 pb-2">
            <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-muted text-[length:var(--ui-text-lg)] font-semibold">{name.slice(0, 1)}</span>
            <span className="flex min-w-0 flex-1 flex-col">
                <h1 className="truncate text-[length:var(--ui-text-lg)] font-medium">{name}</h1>
                {description === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{description}</span>}
            </span>
            <dl className="flex flex-wrap gap-6">
                {statuses.map((status) => (
                    <div key={status.label} className="flex flex-col gap-1.5" data-status={status.label}>
                        <dt className="text-[length:var(--ui-text-xs)] text-muted-foreground">{status.label}</dt>
                        <dd><StatusBadge tone={status.tone} label={status.value} /></dd>
                    </div>
                ))}
            </dl>
        </header>
    );
}

/** 초안 지우기. 써 보기로 설치한 조직의 설치도 함께 걷히므로 한 번 더 묻는다 */
function DeleteDraft({ version, busy, onDelete }: { readonly version: string; readonly busy: boolean; readonly onDelete: () => void })
{
    return (
        <AlertDialog>
            <AlertDialogTrigger render={<Button variant="outline" size="sm" disabled={busy} className="border-destructive/60 text-destructive hover:text-destructive" />}>
                <Trash />
                초안 지우기
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>{version} 초안을 지울까요?</AlertDialogTitle>
                    <AlertDialogDescription>이 버전을 써 보기로 설치한 조직에서도 앱이 빠져요. 지운 버전은 되살릴 수 없어요.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>닫기</AlertDialogCancel>
                    <AlertDialogAction variant="destructive" onClick={onDelete}>지우기</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}

const versionLabel = (version: VersionView): string => `${version.read.version} · ${version.submission === undefined ? "초안" : SUBMISSION_STATUS[version.submission.status].label}`;

interface ToolbarProps
{
    readonly version: VersionView;
    readonly versions: ReadonlyArray<VersionView>;
    readonly reviewMissing: boolean;
    readonly canSubmit: boolean;
    readonly busy: boolean;
    readonly onRecheck: () => void;
    /** 그 앱의 최신 판이고 아직 내지 않았으면 지울 수 있다 */
    readonly deletable: boolean;
    readonly onDelete: () => void;
    readonly onOpenReview: () => void;
    readonly onSubmit: () => void;
}

export function SubmitToolbar({ version, versions, reviewMissing, canSubmit, busy, onRecheck, deletable, onDelete, onOpenReview, onSubmit }: ToolbarProps)
{
    const router = useRouter();
    const submitted = version.submission;

    return (
        <div role="toolbar" aria-label="버전" className="flex flex-wrap items-center gap-2 border-y px-6 py-2.5">
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="sm" className="min-w-40 justify-between" aria-label="버전 고르기" />}>
                    {versionLabel(version)}
                    <ChevronsUpDown className="text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuGroup>
                        <DropdownMenuLabel>버전</DropdownMenuLabel>
                        {versions.map((entry) => (
                            <DropdownMenuItem key={entry.id} onClick={() => router.push(entry.submission === undefined ? paths.submitVersion(entry.id) : paths.submission(entry.submission.id))}>
                                <span className={cn(entry.id === version.id ? "font-medium" : "")}>{versionLabel(entry)}</span>
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="더 보기" />}>
                    <MoreHorizontal />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                    <DropdownMenuItem onClick={onRecheck}><RefreshCw />다시 검사</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={paths.apps()} />}>
                <Upload />
                새 버전 올리기
            </Button>
            {deletable ? <DeleteDraft version={version.read.version} busy={busy} onDelete={onDelete} /> : null}
            {submitted === undefined
                ? (
                    <>
                        <Button variant="outline" size="sm" onClick={onOpenReview} className={cn(reviewMissing ? "border-destructive/60 text-destructive hover:text-destructive" : "")}>
                            {reviewMissing ? <TriangleAlert /> : null}
                            {reviewMissing ? "리뷰 정보 적기" : "리뷰 정보 고치기"}
                        </Button>
                        <Button size="sm" disabled={busy || !canSubmit} onClick={onSubmit}>
                            <Send />
                            심사 요청하기
                        </Button>
                    </>
                )
                : <Button size="sm" nativeButton={false} render={<Link href={paths.submission(submitted.id)} />}>제출 보기</Button>}
        </div>
    );
}
