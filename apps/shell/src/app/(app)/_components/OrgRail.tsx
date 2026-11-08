"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@os-playground/ui/components/tooltip";
import { Plus } from "@os-playground/ui/icons";

import { initialOf, switchOrg, type Me } from "@/lib/meApi";
import { waitingCount } from "@/lib/nav";
import { paths } from "@/lib/paths";

import { CreateOrgDialog } from "./CreateOrgDialog";

/**
 * 조직 레일. Slack 의 맨 왼쪽 줄을 따른다(화면 사진): 조직마다 둥근 네모 하나, 지금 조직에 고리, 읽지 않은 것의 배지, 목록 끝에 「+」.
 *
 * ⚠ 조직은 들어온 사람이 속한 조직들이다(`/api/me`). 다른 조직을 누르면 조직 쿠키를 바꾸고 처음 화면을 새로 연다. 화면의 상태(대화 · 목록)가
 *    앞 조직의 것으로 남지 않게 문서를 통째로 다시 읽는다.
 * ⚠ 목록 끝의 「+」는 조직 만들기(12c)다. 서버가 구운 틀과 기다리는 동안의 레일에서는 꺼 둔다.
 * ⚠ 배지는 지금 조직에서 승인을 기다리는 세션의 수다(채널의 스레드도 센다). 주소가 바뀔 때마다 다시 센다. 다른 조직의 수는 세지 않는다.
 * ⚠ 레일은 셸 블록 밖에 선다. 블록의 사이드바가 화면 왼쪽에 붙박인(`fixed`) 판이라, 셸이 레일의 폭만큼 그 판을 오른쪽으로 민다(`AppShell`).
 */
const isStatusRow = (value: unknown): value is { readonly status?: string } =>
    typeof value === "object" && value !== null && (!("status" in value) || typeof value.status === "string");

const TILE = "relative flex size-9 items-center justify-center rounded-lg font-bold";

function Current({ name, badge }: { readonly name: string; readonly badge: number })
{
    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <Link
                        href={paths.home()}
                        aria-current="true"
                        aria-label={badge === 0 ? name : `${name}, 승인을 기다리는 세션 ${badge}개`}
                        className={`${TILE} bg-primary text-primary-foreground ring-2 ring-foreground/80 ring-offset-2 ring-offset-background`}
                    />
                }
            >
                {initialOf(name)}
                {badge === 0
                    ? null
                    : (
                        <span aria-hidden className="absolute -right-1.5 -bottom-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive-soft px-1 text-[length:var(--ui-text-xs)] font-semibold text-destructive ring-2 ring-background">
                            {badge}
                        </span>
                    )}
            </TooltipTrigger>
            <TooltipContent side="right">{name}</TooltipContent>
        </Tooltip>
    );
}

function Other({ id, name }: { readonly id: string; readonly name: string })
{
    const [moving, setMoving] = useState(false);

    return (
        <Tooltip>
            <TooltipTrigger
                render={
                    <button
                        type="button"
                        aria-label={name}
                        disabled={moving}
                        className={`${TILE} bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground`}
                        onClick={() =>
                        {
                            setMoving(true);
                            void switchOrg(id).then((sent) =>
                            {
                                if (sent.ok)
                                {
                                    window.location.assign(paths.home());

                                    return;
                                }

                                setMoving(false);
                            });
                        }}
                    />
                }
            >
                {initialOf(name)}
            </TooltipTrigger>
            <TooltipContent side="right">{name}</TooltipContent>
        </Tooltip>
    );
}

/**
 * 레일의 틀. 서버가 구운 틀과 기다리는 동안(`pending`)에는 지금 조직의 자리에 같은 크기의 막대 하나가 선다. 조직이 하나뿐인 사람이 가장 많아,
 * 값이 와도 「+」가 움직이지 않는다.
 */
export function OrgRailFrame({ me, badge = 0, onAdd, pending = false }: { readonly me?: Me; readonly badge?: number; readonly onAdd?: () => void; readonly pending?: boolean })
{
    return (
        <nav aria-label="조직" aria-busy={pending || undefined} className="flex w-[var(--org-rail-width)] shrink-0 flex-col items-center gap-3 py-3">
            {pending ? <span aria-hidden data-slot="skeleton" className="cn-skeleton size-9 animate-pulse rounded-lg" /> : null}
            {(me?.organizations ?? []).map((organization) => (organization.id === me?.current.id
                ? <Current key={organization.id} name={organization.name} badge={badge} />
                : <Other key={organization.id} id={organization.id} name={organization.name} />))}
            <Button variant="ghost" size="icon" className="rounded-lg text-muted-foreground" aria-label="조직 만들기" disabled={onAdd === undefined} onClick={onAdd}><Plus aria-hidden /></Button>
        </nav>
    );
}

export function OrgRail({ me: loading }: { readonly me: Promise<Me | undefined> })
{
    const me = use(loading);
    const pathname = usePathname();
    const [badge, setBadge] = useState(0);
    const [adding, setAdding] = useState(false);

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

    return (
        <>
            <OrgRailFrame me={me} badge={badge} onAdd={() => setAdding(true)} />
            <CreateOrgDialog open={adding} onOpenChange={setAdding} />
        </>
    );
}
