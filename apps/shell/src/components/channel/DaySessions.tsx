"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Calendar } from "@os-playground/ui/icons";

import { channelDayLabel } from "@/lib/channel";
import type { DaySession } from "@/lib/channelApi";
import { statusWord } from "@/lib/format";
import { paths } from "@/lib/paths";

/**
 * 코디네이터의 채널 세션(10c-4)을 여는 자리. 채널 머리에 「코디네이터의 하루」로 서고, 누르면 코디네이터의 이름 아래 날짜마다 그날
 * 채널 세션으로 가는 줄이 선다(오늘 · 어제 · 지난 날). 화면에서는 「세션」이라는 말 대신 하루로 부른다.
 *
 * ⚠ 채널 세션은 스레드가 아니고 「최근 세션」 · DM 에도 서지 않는다. 사람이 그 세션을 여는 길은 이 자리뿐이다.
 * ⚠ 채널 세션이 하나도 없으면 서지 않는다. 사람이 열 길이 없고, 에이전트가 코디네이터에게 말을 전하거나 하루 끝 정리가 돌면 선다.
 * ⚠ 날짜는 그 채널의 시간대로 센 날이고, 오늘 · 어제는 이 창의 시계로 가린다.
 */
export function DaySessions({ coordinator, days }: { readonly coordinator: string; readonly days: ReadonlyArray<DaySession> })
{
    const [now, setNow] = useState(0);

    useEffect(() => setNow(Date.now()), [days]);

    if (days.length === 0)
    {
        return null;
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}><Calendar data-icon="inline-start" aria-hidden />코디네이터의 하루</DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-56">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>{coordinator}</DropdownMenuLabel>
                    {days.map((day) => (
                        <DropdownMenuItem key={day.sessionId} render={<Link href={paths.session(day.sessionId)} />}>
                            <span className="truncate">{channelDayLabel(day.day, now)}</span>
                            <span className="ml-auto text-muted-foreground">{statusWord(day.status)}</span>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
