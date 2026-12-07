"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";

import { startSessionAction } from "@/app/(app)/_lib/sessionActions";
import { ErrorText } from "@/components/screen/ErrorText";
import { ScreenFrame, ScreenPending } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import type { OpenTargetView } from "@/lib/store";

/**
 * 딥링크 「앱 열기」(7c-4, ChatGPT 의 `chatgpt.com/plugins/<번호>?open_in_app` 에 해당). 개발자가 제 홈의 단추에 이 주소를 건다.
 *
 * - 이 조직에 설치했으면 첫 메시지(`?prompt=`, 없으면 「<앱> 앱으로 할 일을 도와줘」)을 채운 채로 새 세션을 연다. 세션은 사람이 「새 세션에서 열기」를 눌러야 열린다.
 * - 설치하지 않았으면 스토어의 상세로 보내고, 설치한 뒤 이 화면으로 돌아온다(`?then=open`).
 *
 * ⚠ 주소를 여는 것만으로 세션을 열지 않는다. 남이 보낸 링크 하나로 사람의 이름으로 말이 나가지 않게 한다.
 * ⚠ **목적지는 서버가 읽고**(`apps/_lib/loadApps.ts`) 설치하지 않은 앱이면 서버가 스토어로 `redirect` 한다(`apps/open/[id]/page.tsx`). 이 화면은 설치한 앱의 첫 메시지 칸만 그린다.
 *    「새 세션에서 열기」는 Server Action 이고(2026-11-12) 세션으로 옮겨 가므로 다시 그리지 않는다.
 */

export function OpenScreen({ target }: { readonly target: OpenTargetView | undefined })
{
    const router = useRouter();
    const [text, setText] = useState(target?.kind === "installed" ? target.prompt : "");
    const [error, setError] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();

    if (target === undefined || target.kind !== "installed")
    {
        return <ScreenFrame title="앱 열기"><p role="alert" className="text-muted-foreground">이 조직에 없는 앱이에요. 스토어에서 찾아 주세요.</p></ScreenFrame>;
    }

    const open = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await startSessionAction(text);

            if (sent.ok)
            {
                router.push(paths.session(sent.value.id));

                return;
            }

            setError(sent.error);
        });
    };

    return (
        <ScreenFrame title={`${target.name} 열기`}>
            <Field>
                <FieldLabel htmlFor="open-prompt">첫 메시지</FieldLabel>
                <Textarea id="open-prompt" rows={3} value={text} onChange={(event) => setText(event.target.value)} />
            </Field>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <div><Button disabled={busy || text.trim() === ""} onClick={open}>새 세션에서 열기</Button></div>
        </ScreenFrame>
    );
}

/** 앱을 기다리는 동안의 「앱 열기」. 같은 칸과 단추가 서고 이름과 첫 메시지만 막대다. 입력칸은 갈 곳이 없어 막는다 */
export function OpenScreenPending()
{
    return (
        <ScreenPending>
            <fieldset disabled className="contents">
                <Field>
                    <FieldLabel htmlFor="open-prompt">첫 메시지</FieldLabel>
                    <Textarea id="open-prompt" rows={3} value="" readOnly />
                </Field>
                <div><Button>새 세션에서 열기</Button></div>
            </fieldset>
        </ScreenPending>
    );
}
