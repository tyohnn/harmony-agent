"use client";

import { use, useState } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Plus } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { initialOf, moveToOrg, type Me } from "@/lib/meApi";

import { CreateOrgDialog } from "./CreateOrgDialog";

/**
 * 조직 목록을 숨겼을 때의 조직 고르기. Slack 처럼 아이콘 줄 맨 위에 지금 조직의 칸이 서고, 마우스를 올리면(누르거나 키보드로 열어도) 속한
 * 조직들과 「조직 만들기」가 펼쳐진다.
 *
 * ⚠ 조직 목록(레일)이 보일 때는 숨는다. 같은 것이 두 번 서지 않게 문서의 `data-org-rail` 로 CSS 가 고른다(`orgRailToggle`).
 * ⚠ 들어온 사람이 오기 전에는 같은 크기의 막대가 선다(`OrgSwitcherFrame`).
 */
const TILE = "flex size-9 shrink-0 items-center justify-center rounded-lg font-bold";

export function OrgSwitcherFrame()
{
    return <span aria-hidden data-slot="skeleton" className={cn(TILE, "cn-skeleton animate-pulse")} />;
}

export function OrgSwitcher({ me: loading }: { readonly me: Promise<Me | undefined> })
{
    const me = use(loading);
    const [adding, setAdding] = useState(false);

    if (me === undefined)
    {
        return <OrgSwitcherFrame />;
    }

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    openOnHover
                    delay={100}
                    closeDelay={200}
                    aria-label={`조직 고르기, 지금 ${me.current.name}`}
                    className={cn(TILE, "bg-primary text-primary-foreground ring-2 ring-foreground/80 ring-offset-2 ring-offset-background")}
                >
                    {initialOf(me.current.name)}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="bottom" className="min-w-64">
                    <DropdownMenuGroup>
                        {me.organizations.map((organization) =>
                        {
                            const current = organization.id === me.current.id;

                            return (
                                <DropdownMenuItem
                                    key={organization.id}
                                    aria-current={current ? "true" : undefined}
                                    onClick={() =>
                                    {
                                        if (!current)
                                        {
                                            void moveToOrg(organization.id);
                                        }
                                    }}
                                >
                                    <span
                                        aria-hidden
                                        className={cn(
                                            "flex size-8 shrink-0 items-center justify-center rounded-lg text-[length:var(--ui-text-sm)] font-bold",
                                            current ? "bg-primary text-primary-foreground ring-2 ring-foreground/80" : "bg-muted text-muted-foreground",
                                        )}
                                    >
                                        {initialOf(organization.name)}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate font-medium">{organization.name}</span>
                                </DropdownMenuItem>
                            );
                        })}
                    </DropdownMenuGroup>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setAdding(true)}>
                        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"><Plus /></span>
                        조직 만들기
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <CreateOrgDialog open={adding} onOpenChange={setAdding} />
        </>
    );
}
