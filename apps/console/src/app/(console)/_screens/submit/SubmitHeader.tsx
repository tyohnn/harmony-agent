"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import type { Tone } from "@os-playground/blocks/tone";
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

const versionLabel = (version: VersionView): string => `${version.read.version} · ${version.submission === undefined ? "초안" : SUBMISSION_STATUS[version.submission.status].label}`;

interface ToolbarProps
{
    readonly version: VersionView;
    readonly versions: ReadonlyArray<VersionView>;
    readonly reviewMissing: boolean;
    readonly canSubmit: boolean;
    readonly busy: boolean;
    readonly onRecheck: () => void;
    readonly onClearDraft: () => void;
    readonly onOpenReview: () => void;
    readonly onSubmit: () => void;
}

export function SubmitToolbar({ version, versions, reviewMissing, canSubmit, busy, onRecheck, onClearDraft, onOpenReview, onSubmit }: ToolbarProps)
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
                    {submitted === undefined ? <DropdownMenuItem variant="destructive" onClick={onClearDraft}><Trash />적은 리뷰 정보 지우기</DropdownMenuItem> : null}
                </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" nativeButton={false} render={<Link href={paths.apps()} />}>
                <Upload />
                새 버전 올리기
            </Button>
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
