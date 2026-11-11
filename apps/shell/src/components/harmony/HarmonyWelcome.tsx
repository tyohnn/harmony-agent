"use client";

import { useEffect, useState } from "react";

import { Button } from "@os-playground/ui/components/button";

import { fetchMe } from "@/lib/meApi";
import { harmonyGreeting, HARMONY_SUGGESTIONS } from "@/lib/harmonyFace";

import { HarmonyFace } from "./HarmonyFace";

/**
 * 하모니와의 첫 화면에서 입력칸 위에 서는 인사(하모니의 방, 2026-11-11). 큰 얼굴과 들어온 사람을 부르는 인사다. 할 일의 안내는 입력칸과 해 볼 말이 한다.
 *
 * ⚠ 셸(아이콘 줄 · 사이드바 · 머리)은 건드리지 않는다. 첫 말 화면의 가운데 내용만 바꾼다.
 * ⚠ 인사는 입력칸 위에 띄워 선다(입력칸을 밀지 않으려고). 높이가 낮은 창에서는 큰 얼굴이 화면 머리와 겹치므로 얼굴을 감추고 인사만 둔다.
 * ⚠ 이름은 `/api/me` 에서 받고, 받기 전이나 받지 못하면 이름 없는 인사가 선다. 인사의 자리는 같은 높이로 늘 선다.
 */
export function HarmonyWelcome({ className }: { readonly className?: string })
{
    const [name, setName] = useState<string | undefined>(undefined);

    useEffect(() =>
    {
        let current = true;

        void fetchMe().then((answer) =>
        {
            if (current && answer.kind === "ready")
            {
                setName(answer.me.user.name);
            }
        });

        return () =>
        {
            current = false;
        };
    }, []);

    return (
        <div data-slot="harmony-welcome" className={`flex flex-col items-center gap-3 text-center ${className ?? ""}`}>
            <HarmonyFace size={120} className="[@media(max-height:760px)]:hidden" />
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{harmonyGreeting(name)}</h1>
        </div>
    );
}

/** 입력칸 아래의 해 볼 말. 누르면 그 말이 입력칸에 담긴다 */
export function HarmonySuggestions({ onPick }: { readonly onPick: (text: string) => void })
{
    return (
        <div role="group" aria-label="이렇게 말해 보세요" className="flex flex-wrap justify-center gap-2 pt-2">
            {HARMONY_SUGGESTIONS.map((suggestion) => (
                <Button key={suggestion} type="button" variant="outline" size="sm" onClick={() => onPick(suggestion)}>{suggestion}</Button>
            ))}
        </div>
    );
}
