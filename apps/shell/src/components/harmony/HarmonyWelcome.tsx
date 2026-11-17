"use client";

import { Suspense, use } from "react";

import { Button } from "@os-playground/ui/components/button";

import { harmonyGreeting, HARMONY_SUGGESTIONS } from "@/lib/harmonyFace";

import { HarmonyFace } from "./HarmonyFace";

/**
 * 하모니와의 첫 화면에서 입력칸 위에 서는 인사(하모니의 방, 2026-11-11). 큰 얼굴과 들어온 사람을 호출하는 인사다. 할 일의 안내는 입력칸과 예시 프롬프트가 한다.
 *
 * ⚠ 셸(아이콘 줄 · 사이드바 · 헤더)은 건드리지 않는다. 첫 메시지 화면의 가운데 내용만 바꾼다.
 * ⚠ 인사는 입력칸 위에 떠서 선다(입력칸을 밀지 않으려고). 높이가 낮은 화면에서는 큰 얼굴이 화면 헤더와 겹치므로 얼굴을 감추고 인사만 둔다.
 * ⚠ **이름은 서버가 읽어 약속째 넘긴다**(`sessions/_lib/loadName.ts`, 셸이 읽는 「나」와 같은 창구). 약속이 풀리기 전이나 읽지 못하면 이름 없는 인사가 서고,
 *    인사 영역은 같은 높이로 항상 선다. 브라우저가 마운트 뒤에 `/api/me` 를 호출하지 않는다.
 */
function Welcome({ name, className }: { readonly name: string | undefined; readonly className?: string })
{
    return (
        <div data-slot="harmony-welcome" className={`flex flex-col items-center gap-3 text-center ${className ?? ""}`}>
            <HarmonyFace size={120} className="[@media(max-height:680px)]:hidden" />
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{harmonyGreeting(name)}</h1>
        </div>
    );
}

function NamedWelcome({ name, className }: { readonly name: Promise<string | undefined>; readonly className?: string })
{
    return <Welcome name={use(name)} {...(className === undefined ? {} : { className })} />;
}

export function HarmonyWelcome({ name, className }: { readonly name: Promise<string | undefined>; readonly className?: string })
{
    return (
        <Suspense fallback={<Welcome name={undefined} {...(className === undefined ? {} : { className })} />}>
            <NamedWelcome name={name} {...(className === undefined ? {} : { className })} />
        </Suspense>
    );
}

/** 입력칸 아래의 예시 프롬프트. 누르면 그 말이 입력칸에 담긴다 */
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
