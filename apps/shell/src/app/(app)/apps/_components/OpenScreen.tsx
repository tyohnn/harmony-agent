"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Schema } from "effect";

import { Button } from "@os-playground/ui/components/button";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ScreenFrame, ScreenPending } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { OpenTargetView } from "@/lib/store";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 딥링크 「앱 열기」(7c-4, ChatGPT 의 `chatgpt.com/plugins/<번호>?open_in_app` 에 해당). 개발자가 제 홈의 단추에 이 주소를 건다.
 *
 * - 이 조직에 설치했으면 첫 말(`?prompt=`, 없으면 「<앱> 앱으로 할 일을 도와줘」)을 채운 채로 새 세션을 연다. 세션은 사람이 「새 세션에서 열기」를 눌러야 열린다.
 * - 설치하지 않았으면 스토어의 상세로 보내고, 설치한 뒤 이 화면으로 돌아온다(`?then=open`).
 *
 * ⚠ 주소를 여는 것만으로 세션을 열지 않는다. 남이 보낸 링크 하나로 사람의 이름으로 말이 나가지 않게 한다.
 */
const Started = Schema.Struct({ id: Schema.String });

export function OpenScreen({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<{ prompt?: string }> })
{
    const { id } = use(params);
    const { prompt } = use(searchParams);
    const router = useRouter();
    const [target, setTarget] = useState<OpenTargetView | undefined | null>(null);
    const [text, setText] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() =>
    {
        void read(OpenTargetView, paths.appOpenApi(id, prompt)).then((found) =>
        {
            if (found?.kind === "store")
            {
                router.replace(`${paths.storeApp(found.slug)}?then=open`);

                return;
            }

            if (found?.kind === "installed")
            {
                setText(found.prompt);
            }

            setTarget(found);
        });
    }, [id, prompt, router]);

    if (target === null)
    {
        return <OpenScreenPending />;
    }

    if (target === undefined || target.kind !== "installed")
    {
        return <ScreenFrame title="앱 열기"><p role="alert" className="text-muted-foreground">이 조직에 없는 앱이에요. 스토어에서 찾아 주세요.</p></ScreenFrame>;
    }

    const open = (): void =>
    {
        setBusy(true);
        setError(null);
        void send(Started, paths.sessionsApi(), json("POST", { text })).then((sent) =>
        {
            setBusy(false);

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
                <FieldLabel htmlFor="open-prompt">첫 말</FieldLabel>
                <Textarea id="open-prompt" rows={3} value={text} onChange={(event) => setText(event.target.value)} />
            </Field>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <div><Button disabled={busy || text.trim() === ""} onClick={open}>새 세션에서 열기</Button></div>
        </ScreenFrame>
    );
}

/** 앱을 기다리는 동안의 「앱 열기」. 같은 칸과 단추가 서고 이름과 첫 말만 막대다. 입력칸은 갈 곳이 없어 막는다 */
export function OpenScreenPending()
{
    return (
        <ScreenPending>
            <fieldset disabled className="contents">
                <Field>
                    <FieldLabel htmlFor="open-prompt">첫 말</FieldLabel>
                    <Textarea id="open-prompt" rows={3} value="" readOnly />
                </Field>
                <div><Button>새 세션에서 열기</Button></div>
            </fieldset>
        </ScreenPending>
    );
}
