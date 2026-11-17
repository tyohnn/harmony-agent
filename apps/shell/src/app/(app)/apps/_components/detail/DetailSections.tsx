"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { ChevronDown, ChevronRight } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { SkillTile } from "@/app/(app)/skills/_components/SkillRows";

import { DetailSection } from "./AppDetail";

/**
 * 상세 본문 칸의 두 단락(2026-11-17): 「커넥터」(테두리 카드 안의 커넥터 줄)와 「스킬」(스킬 줄).
 *
 * ⚠ 앱 하나에 커넥터는 하나까지라 보통 줄 하나다. 커넥터 상세는 같은 커넥터의 연결(계정)마다 줄이 선다.
 * ⚠ 줄의 오른쪽(연결 상태와 단추)은 화면이 `AppConnection` 을 끼운다. 연결 흐름을 여기서 다시 짜지 않는다.
 * ⚠ 줄 사이의 선은 줄의 테두리가 아니라 따로 그린 곧은 1px 선이고 이름의 칸에서 시작한다(「내 앱」 줄과 같다). 마지막 줄 뒤에는 서지 않는다.
 * ⚠ 펼친 줄의 한 줄은 화면이 짓는다(`connectorDetail`). 이름 바꾸기처럼 펼친 자리에서 하는 일도 `detail` 로 받는다.
 */
export interface ConnectorRowItem
{
    readonly key: string;
    readonly name: string;
    readonly logo?: string | undefined;
    /** 오른쪽: 연결 상태와 단추 */
    readonly state?: ReactNode;
    /** 오른쪽 끝의 `···` */
    readonly menu?: ReactNode;
    /** 펼치면 서는 자리 */
    readonly detail?: ReactNode;
    readonly defaultOpen?: boolean;
    /** 화면이 펼쳐 둔다(이름 바꾸기 · 연결 안내 버전처럼 펼친 자리에서 할 일이 있을 때) */
    readonly expanded?: boolean;
}

function ConnectorRow({ item }: { readonly item: ConnectorRowItem })
{
    const [toggled, setOpen] = useState(item.defaultOpen === true);
    const open = toggled || item.expanded === true;

    return (
        <li data-connector-row={item.key} className="relative flex flex-col gap-2 px-3 py-3 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:left-[5.5rem] after:h-px after:bg-border after:content-[''] last:after:hidden">
            <div className="flex items-center gap-2">
                {item.detail === undefined
                    ? <span aria-hidden className="size-6 shrink-0" />
                    : (
                        <Button variant="ghost" size="icon-sm" aria-expanded={open} aria-label={`${item.name} 자세히`} onClick={() => setOpen(!open)}>
                            {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                        </Button>
                    )}
                <LogoTile name={item.name} src={item.logo} />
                <h3 className="min-w-0 truncate font-medium">{item.name}</h3>
                <span className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1">{item.state}{item.menu}</span>
            </div>
            {open && item.detail !== undefined ? <div className="pl-[4.25rem] text-[length:var(--ui-text-sm)] text-muted-foreground">{item.detail}</div> : null}
        </li>
    );
}

/** 「커넥터」: 테두리 카드 안의 줄들. 줄이 없으면 빈 한 줄과 `empty`(소유자의 「커넥터 연결하기」 같은 것)가 선다. `footer` 는 카드의 맨 밑이다 */
export function ConnectorSection({ rows, empty, action, footer }: { readonly rows: ReadonlyArray<ConnectorRowItem>; readonly empty?: ReactNode; readonly action?: ReactNode; readonly footer?: ReactNode })
{
    return (
        <DetailSection title="커넥터" action={action}>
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
                        {footer === undefined ? null : <div className="border-t px-4 py-4">{footer}</div>}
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
    /** 있으면 이름이 그리로 가는 링크다(조직 앱의 스킬 편집기) */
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
