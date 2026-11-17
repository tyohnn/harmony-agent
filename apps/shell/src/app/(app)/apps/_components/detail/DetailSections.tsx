"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { ChevronDown, ChevronRight, Copy } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { SkillTile } from "@/app/(app)/skills/_components/SkillRows";

import { DetailSection } from "./AppDetail";

/**
 * 상세 본문 칸의 두 단락(2026-11-17): 「커넥터」(테두리 카드 안의 커넥터 줄)와 「스킬」(스킬 줄).
 *
 * ⚠ 커넥터 줄은 실물 Claude 의 줄이다. 접으면 ⌄ · 로고 · 이름 · 오른쪽의 연결 상태와 `···`(`state`), 펼치면 이름표와 값의 두 칸:
 *    「커넥터 URL」(복사 단추) · 「로그인」 · 「도구」(수와 이름, 권한 탭으로) · 「내 연결」. 같은 커넥터의 연결이 여럿이면 줄도 여럿이다.
 * ⚠ 줄의 오른쪽(연결 상태와 `···`)은 화면이 끼운다(`apps/[id]/_components/ConnectorRowState`). 연결 흐름을 여기서 다시 짜지 않는다.
 * ⚠ 줄 사이의 선은 줄의 테두리가 아니라 따로 그린 곧은 1px 선이고 이름의 칸에서 시작한다(「내 앱」 줄과 같다). 마지막 줄 뒤에는 서지 않는다.
 */
export interface ConnectorTools
{
    readonly names: ReadonlyArray<string>;
    /** 있으면 도구 줄이 그리로 가는 링크다(권한 탭) */
    readonly href?: string;
}

export interface ConnectorRowItem
{
    readonly key: string;
    readonly name: string;
    readonly logo?: string | undefined;
    /** 오른쪽: 연결 상태와 단추, `···` */
    readonly state?: ReactNode;
    /** 펼친 자리의 「커넥터 URL」 */
    readonly url?: string | undefined;
    /** 펼친 자리의 「로그인」(필요 · 필요 없음 · API 키) */
    readonly signIn?: string | undefined;
    /** 펼친 자리의 「도구」. 도구를 모르면 `note` 의 한 줄이고, 그것도 없으면 칸이 서지 않는다 */
    readonly tools?: ConnectorTools | { readonly note: string } | undefined;
    /** 펼친 자리의 「내 연결」 */
    readonly mine?: ReactNode;
    /** 이름표 위에 서는 자리(이름 바꾸기 · 안 붙은 연결의 버전) */
    readonly extra?: ReactNode;
    readonly defaultOpen?: boolean;
    /** 화면이 펼쳐 둔다(이름 바꾸기처럼 펼친 자리에서 할 일이 있을 때) */
    readonly expanded?: boolean;
}

function CopyUrl({ name, url }: { readonly name: string; readonly url: string })
{
    return (
        <span className="flex min-w-0 items-center gap-1">
            <span className="min-w-0 truncate text-foreground">{url}</span>
            <Button variant="ghost" size="icon-xs" aria-label={`${name} 커넥터 URL 복사`} onClick={() => void navigator.clipboard?.writeText(url).catch(() => undefined)}><Copy aria-hidden /></Button>
        </span>
    );
}

function ToolsValue({ tools }: { readonly tools: ConnectorTools | { readonly note: string } })
{
    if ("note" in tools)
    {
        return <span>{tools.note}</span>;
    }

    const line = <><span className="mr-2 text-foreground tabular-nums">{tools.names.length}</span>{tools.names.join(", ")}</>;

    return tools.href === undefined ? <span>{line}</span> : <Link href={tools.href} className="underline-offset-4 hover:underline">{line}</Link>;
}

function Facts({ item }: { readonly item: ConnectorRowItem })
{
    const rows: ReadonlyArray<readonly [string, ReactNode]> = [
        ...(item.url === undefined ? [] : [["커넥터 URL", <CopyUrl key="url" name={item.name} url={item.url} />] as const]),
        ...(item.signIn === undefined ? [] : [["로그인", <span key="sign-in" className="text-foreground">{item.signIn}</span>] as const]),
        ...(item.tools === undefined ? [] : [["도구", <ToolsValue key="tools" tools={item.tools} />] as const]),
        ...(item.mine === undefined ? [] : [["내 연결", item.mine] as const]),
    ];

    return (
        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4 gap-y-3">
            {rows.map(([label, value]) => (
                <div key={label} className="contents">
                    <dt>{label}</dt>
                    <dd className="min-w-0 break-words">{value}</dd>
                </div>
            ))}
        </dl>
    );
}

function ConnectorRow({ item }: { readonly item: ConnectorRowItem })
{
    const [toggled, setOpen] = useState(item.defaultOpen === true);
    const open = toggled || item.expanded === true;

    return (
        <li data-connector-row={item.key} className="relative flex flex-col gap-3 px-3 py-3 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[5.5rem] after:h-px after:bg-border after:content-[''] last:after:hidden">
            <div className="flex items-center gap-2">
                <Button variant="ghost" size="icon-sm" aria-expanded={open} aria-label={`${item.name} 자세히`} onClick={() => setOpen(!open)}>
                    {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                </Button>
                <LogoTile name={item.name} src={item.logo} />
                <h3 className="min-w-0 truncate font-medium">{item.name}</h3>
                <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">{item.state}</span>
            </div>
            {open
                ? (
                    <div className="flex flex-col gap-3 pb-1 pl-[4.25rem] text-[length:var(--ui-text-sm)] text-muted-foreground">
                        {item.extra}
                        <Facts item={item} />
                    </div>
                )
                : null}
        </li>
    );
}

/** 「커넥터」: 테두리 카드 안의 줄들. 줄이 없으면 빈 한 줄과 `empty`(소유자의 「커넥터 연결하기」 같은 것)가 선다 */
export function ConnectorSection({ rows, empty }: { readonly rows: ReadonlyArray<ConnectorRowItem>; readonly empty?: ReactNode })
{
    return (
        <DetailSection title="커넥터">
            {rows.length === 0
                ? (
                    <div className="flex flex-col items-start gap-3 rounded-xl border px-4 py-4 text-[length:var(--ui-text-sm)]">
                        <p className="text-muted-foreground">이 앱에는 커넥터가 없어요.</p>
                        {empty}
                    </div>
                )
                : (
                    <div className="rounded-xl border">
                        <ul aria-label="커넥터 목록" className="flex flex-col">{rows.map((item) => <ConnectorRow key={item.key} item={item} />)}</ul>
                    </div>
                )}
        </DetailSection>
    );
}

export interface SkillRowItem
{
    readonly key: string;
    readonly name: string;
    readonly description?: string | undefined;
    /** 있으면 이름이 그리로 가는 링크다(그 스킬의 `SKILL.md` 를 연 「파일」 탭) */
    readonly href?: string;
    readonly tags?: ReactNode;
}

/** 「스킬」: 아이콘 · 이름 · 잘린 설명의 줄. `label` 은 줄 목록의 이름이다 */
export function SkillSection({ rows, label = "스킬 목록", action }: { readonly rows: ReadonlyArray<SkillRowItem>; readonly label?: string; readonly action?: ReactNode })
{
    return (
        <DetailSection title="스킬" count={rows.length} action={action}>
            {rows.length === 0
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">이 앱에는 스킬이 없어요.</p>
                : (
                    <ul aria-label={label} data-badge-size="sm" data-reveal="" className="flex flex-col">
                        {rows.map((row) => (
                            <li key={row.key} data-skill={row.name} className="relative flex items-center gap-3 py-2.5 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-12 after:h-px after:bg-border after:content-[''] last:after:hidden">
                                <SkillTile />
                                <span className="flex min-w-0 flex-1 flex-col">
                                    <span className="flex flex-wrap items-center gap-2">
                                        {row.href === undefined ? <span className="font-medium">{row.name}</span> : <Link href={row.href} className="font-medium hover:underline">{row.name}</Link>}
                                        {row.tags}
                                    </span>
                                    {row.description === undefined || row.description === "" ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{row.description}</span>}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
        </DetailSection>
    );
}
