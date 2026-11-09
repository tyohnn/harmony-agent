"use client";

import { Suspense, use, useState, type ReactNode } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ChevronDown, Plus } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { initialOf, moveToOrg, type Me } from "@/lib/meApi";

import { CreateOrgDialog } from "./CreateOrgDialog";

/**
 * 조직 고르기. 사이드바 머리의 조직 이름이 단추이고, 누르면 속한 조직들과 「조직 만들기」가 펼쳐진다(Slack 의 사이드바 머리를 따른다).
 * 조직 레일과 아이콘 줄의 조직 칸은 두지 않는다(2026-11-09).
 *
 * ⚠ 셸 블록이 머리의 요소로 이것을 받아(`brand.render`) 제 모양(`className`)과 네모 글자 · 이름(`children`)을 실어 복제한다.
 * ⚠ 들어온 사람이 오기 전에는 같은 모양의 누를 수 없는 줄이 선다. 블록의 머리가 값을 기다리지 않게 경계를 여기에 둔다.
 * ⚠ 다른 조직을 고르면 조직 쿠키를 바꾸고 문서를 통째로 다시 읽는다(`moveToOrg`). 화면의 상태가 앞 조직의 것으로 남지 않는다.
 */
type Shape = { readonly className?: string; readonly children?: ReactNode };

const TRIGGER = "-mx-1.5 rounded-md px-1.5 py-1 outline-offset-2 hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent";

function Chevron()
{
    return <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground group-data-[collapsible=icon]:hidden" />;
}

function Loaded({ me: loading, className, children }: Shape & { readonly me: Promise<Me | undefined> })
{
    const me = use(loading);
    const [adding, setAdding] = useState(false);

    if (me === undefined)
    {
        return <span className={cn(className, TRIGGER)}>{children}</span>;
    }

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger aria-label={`조직 고르기, 지금 ${me.current.name}`} className={cn(className, TRIGGER)}>
                    {children}
                    <Chevron />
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

export function OrgMenu({ me, className, children }: Shape & { readonly me: Promise<Me | undefined> })
{
    return (
        <Suspense fallback={<span className={cn(className, TRIGGER)}>{children}<Chevron /></span>}>
            <Loaded me={me} className={className}>{children}</Loaded>
        </Suspense>
    );
}
