"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { Plus } from "@os-playground/ui/icons";

import { waitingCount } from "@/lib/nav";
import { paths } from "@/lib/paths";

/**
 * 조직 레일. Slack 의 맨 왼쪽 줄을 따른다(화면 사진): 조직마다 둥근 네모 하나, 지금 조직에 고리, 읽지 않은 것의 배지, 목록 끝에 「+」.
 *
 * ⚠ 조직은 지금 하나(로컬 테넌트)다. 조직을 오가고 더하는 일은 12단계에서 열리므로 「+」는 꺼 둔다.
 * ⚠ 배지는 승인을 기다리는 세션의 수다(채널의 스레드도 센다). 주소가 바뀔 때마다 다시 센다.
 * ⚠ 레일은 셸 블록 밖에 선다. 블록의 사이드바가 화면 왼쪽에 붙박인(`fixed`) 판이라, 셸이 레일의 폭만큼 그 판을 오른쪽으로 민다(`AppShell`).
 */
export const ORG_NAME = "Playground";

const isStatusRow = (value: unknown): value is { readonly status?: string } =>
    typeof value === "object" && value !== null && (!("status" in value) || typeof value.status === "string");

function Org({ badge }: { readonly badge: number })
{
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <Link
                        href={paths.home()}
                        aria-current="true"
                        aria-label={badge === 0 ? ORG_NAME : `${ORG_NAME}, 승인을 기다리는 세션 ${badge}개`}
                        className="relative flex size-9 items-center justify-center rounded-lg bg-primary font-bold text-primary-foreground ring-2 ring-foreground/80 ring-offset-2 ring-offset-background"
                    />
                }
            >
                {ORG_NAME.slice(0, 1)}
                {badge === 0
                    ? null
                    : (
                        <span aria-hidden className="absolute -right-1.5 -bottom-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white ring-2 ring-background">
                            {badge}
                        </span>
                    )}
            </TooltipTrigger>
            <TooltipContent side="right">{ORG_NAME}</TooltipContent>
        </Tooltip>
    );
}

/** 기다리는 동안과 서버가 구운 틀에서 서는 레일. 배지가 없다 */
export function OrgRailFrame({ badge = 0 }: { readonly badge?: number })
{
    return (
        <nav aria-label="조직" className="flex w-[var(--org-rail-width)] shrink-0 flex-col items-center gap-3 py-3">
            <Org badge={badge} />
            <Button variant="ghost" size="icon" className="rounded-lg text-muted-foreground" aria-label="조직 더하기" disabled><Plus aria-hidden /></Button>
        </nav>
    );
}

export function OrgRail()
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

    return <OrgRailFrame badge={badge} />;
}
