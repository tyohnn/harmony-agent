"use client";

import { use, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Plus } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { initialOf, moveToOrg, type Me } from "@/lib/meApi";
import { waitingCount } from "@/lib/nav";
import { paths } from "@/lib/paths";

import { CreateOrgDialog } from "./CreateOrgDialog";

/**
 * 조직 고르기. Slack 에서 워크스페이스 스위처를 숨긴 모양처럼 아이콘 줄 맨 위에 지금 조직의 칸이 서고, 마우스를 올리면(누르거나 키보드로
 * 열어도) 속한 조직들과 「조직 만들기」가 펼쳐진다. 조직 레일은 두지 않는다(2026-11-09).
 *
 * ⚠ 다른 조직을 고르면 조직 쿠키를 바꾸고 문서를 통째로 다시 읽는다(`moveToOrg`). 화면의 상태가 앞 조직의 것으로 남지 않는다.
 * ⚠ 칸의 배지는 지금 조직에서 승인을 기다리는 세션의 수다(채널의 스레드도 센다). 주소가 바뀔 때마다 다시 센다. 다른 조직의 수는 세지 않는다.
 * ⚠ 들어온 사람이 오기 전에는 같은 크기의 막대가 선다(`OrgSwitcherFrame`).
 */
const isStatusRow = (value: unknown): value is { readonly status?: string } =>
    typeof value === "object" && value !== null && (!("status" in value) || typeof value.status === "string");

/** 지금 조직에서 승인을 기다리는 세션의 수. 주소가 바뀔 때마다 다시 센다 */
function useWaiting(): number
{
    const pathname = usePathname();
    const [badge, setBadge] = useState(0);

    useEffect(() =>
    {
        let current = true;

        void fetch(paths.sessionsApi())
            .then(async (response): Promise<unknown> => (response.ok ? response.json() : []))
            .then((body) =>
            {
                if (current)
                {
                    setBadge(Array.isArray(body) ? waitingCount(body.filter(isStatusRow)) : 0);
                }
            })
            .catch(() => undefined);

        return () =>
        {
            current = false;
        };
    }, [pathname]);

    return badge;
}

const TILE = "relative flex size-9 shrink-0 items-center justify-center rounded-lg font-bold";

export function OrgSwitcherFrame()
{
    return <span aria-hidden data-slot="skeleton" className={cn(TILE, "cn-skeleton animate-pulse")} />;
}

export function OrgSwitcher({ me: loading }: { readonly me: Promise<Me | undefined> })
{
    const me = use(loading);
    const [adding, setAdding] = useState(false);
    const badge = useWaiting();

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
                    aria-label={badge === 0 ? `조직 고르기, 지금 ${me.current.name}` : `조직 고르기, 지금 ${me.current.name}, 승인을 기다리는 세션 ${badge}개`}
                    className={cn(TILE, "bg-primary text-primary-foreground ring-2 ring-foreground/80 ring-offset-2 ring-offset-background")}
                >
                    {initialOf(me.current.name)}
                    {badge === 0
                        ? null
                        : (
                            <span aria-hidden className="absolute -right-1.5 -bottom-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive-soft px-1 text-[length:var(--ui-text-xs)] font-semibold text-destructive ring-2 ring-background">
                                {badge}
                            </span>
                        )}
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
