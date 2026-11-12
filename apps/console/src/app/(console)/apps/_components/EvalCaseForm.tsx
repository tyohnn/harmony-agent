"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { EvalCaseView, KIND_LABEL, toolList } from "@/lib/evals";
import { paths } from "@/lib/paths";
import { json, send } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";

/** 평가 케이스를 손으로 담는 칸(7d-4). 호출되지 말아야 할 프롬프트에는 도구를 적지 않는다 */
export function EvalCaseForm({ appId, onAdded }: { readonly appId: string; readonly onAdded: () => void })
{
    const [kind, setKind] = useState<EvalCaseView["kind"]>("positive");
    const [prompt, setPrompt] = useState("");
    const [expectation, setExpectation] = useState("");
    const [tools, setTools] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const add = (): void =>
    {
        setSaving(true);
        setError(null);
        void send(EvalCaseView, paths.appEvalCasesApi(appId), json("POST", { kind, prompt, expectation, expectTools: kind === "positive" ? toolList(tools) : [], source: "manual" })).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setPrompt("");
            setExpectation("");
            setTools("");
            onAdded();
        });
    };

    return (
        <Card className="gap-4 px-4 py-4">
            <h3 className="font-medium">케이스 담기</h3>
            <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
                <Field>
                    <FieldLabel htmlFor="case-kind">종류</FieldLabel>
                    <NativeSelect id="case-kind" value={kind} onChange={(event) => setKind(event.target.value === "negative" ? "negative" : "positive")}>
                        <NativeSelectOption value="positive">{KIND_LABEL.positive}</NativeSelectOption>
                        <NativeSelectOption value="negative">{KIND_LABEL.negative}</NativeSelectOption>
                    </NativeSelect>
                </Field>
                <Field>
                    <FieldLabel htmlFor="case-prompt">사람이 말한 것</FieldLabel>
                    <Input id="case-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} />
                </Field>
            </div>
            <Field>
                <FieldLabel htmlFor="case-expectation">보여야 할 것 (선택)</FieldLabel>
                <Input id="case-expectation" value={expectation} onChange={(event) => setExpectation(event.target.value)} />
                <FieldDescription>사람이 답과 나란히 읽고 판단해요.</FieldDescription>
            </Field>
            {kind === "positive"
                ? (
                    <Field>
                        <FieldLabel htmlFor="case-tools">호출해야 할 도구 (선택)</FieldLabel>
                        <Input id="case-tools" value={tools} onChange={(event) => setTools(event.target.value)} placeholder="list_cards, add_card" />
                        <FieldDescription>적은 도구를 모두 호출해야 통과예요. 비우면 앱의 도구를 하나라도 호출하면 통과예요.</FieldDescription>
                    </Field>
                )
                : null}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <div><Button disabled={saving || prompt.trim() === ""} onClick={add}>담기</Button></div>
        </Card>
    );
}
