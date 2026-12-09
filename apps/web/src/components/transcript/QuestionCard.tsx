"use client";

import { useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Input } from "@os-playground/ui/components/input";
import { Check, MessageCircleQuestion } from "@os-playground/ui/icons";
import { joinAnswer, personName, type Answers, type Question } from "@os-playground/session";

/**
 * 에이전트의 객관식 질문 카드(`AskUserQuestion`, 2026-11-06). 질문마다 보기를 선택하고(여럿 선택면 여럿), 보기에 없으면 「직접 적기」에 적는다.
 *
 * ⚠ **답하지 않은 질문은 답에서 뺀다.** 하나도 답하지 않고 「답하기」를 누를 수는 없고, 그만두려면 「건너뛰기」를 누른다. 건너뛰면 모델은
 *    사람이 답하지 않고 넘어갔다고 읽는다(커널의 `askQuestion`).
 * ⚠ 승인 카드처럼 그 턴을 시작한 사람만 답한다. 남이 시작한 턴이면 단추 대신 기다리는 중으로 선다.
 */
export function QuestionCard({ questions, pending, onAnswer, note }: {
    readonly questions: ReadonlyArray<Question>;
    readonly pending: boolean;
    /** `undefined` 면 건너뛴 것이다 */
    readonly onAnswer: (answers: Answers | undefined) => void;
    /** 단추 대신 설 한 줄(`approvalNote`). 남이 시작한 턴이면 기다리는 중, 다른 사람이 만든 프로젝트면 보기만 한다 */
    readonly note?: string;
})
{
    const [picked, setPicked] = useState<ReadonlyArray<ReadonlyArray<string>>>(questions.map(() => []));
    const [others, setOthers] = useState<ReadonlyArray<string>>(questions.map(() => ""));

    const toggle = (index: number, label: string, multiple: boolean): void =>
        setPicked((current) => current.map((chosen, at) =>
        {
            if (at !== index)
            {
                return chosen;
            }

            if (!multiple)
            {
                return chosen.includes(label) ? [] : [label];
            }

            return chosen.includes(label) ? chosen.filter((each) => each !== label) : [...chosen, label];
        }));

    const answers: Answers = Object.fromEntries(questions.flatMap((question, index) =>
    {
        const answer = joinAnswer(picked[index] ?? [], others[index]);

        return answer === undefined ? [] : [[question.question, answer]];
    }));
    const answered = Object.keys(answers).length;

    return (
        <Card data-slot="question" className="gap-4 border-primary px-4 py-4">
            <p className="flex items-center gap-2 font-medium">
                <MessageCircleQuestion className="size-4 text-primary" aria-hidden />
                에이전트가 물어요
            </p>
            {questions.map((question, index) =>
            {
                const multiple = question.multiSelect === true;

                return (
                    <fieldset key={question.question} data-slot="question-item" className="flex flex-col gap-2" disabled={pending || note !== undefined}>
                        <legend className="flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)]">
                            {question.header === undefined ? null : <span className="rounded bg-muted px-1.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{question.header}</span>}
                            <span className="font-medium">{question.question}</span>
                            {multiple ? <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">여러 개 선택할 수 있어요</span> : null}
                        </legend>
                        <div className="flex flex-col gap-1.5" role={multiple ? "group" : "radiogroup"} aria-label={question.question}>
                            {question.options.map((option) =>
                            {
                                const checked = picked[index]?.includes(option.label) === true;

                                return (
                                    <button
                                        key={option.label}
                                        type="button"
                                        role={multiple ? "checkbox" : "radio"}
                                        aria-checked={checked}
                                        data-checked={checked ? "" : undefined}
                                        onClick={() => toggle(index, option.label, multiple)}
                                        className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-start text-[length:var(--ui-text-sm)] transition-colors hover:bg-muted data-checked:border-primary data-checked:bg-muted disabled:opacity-50"
                                    >
                                        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-border">
                                            {checked ? <Check className="size-3" aria-hidden /> : null}
                                        </span>
                                        <span className="flex min-w-0 flex-col">
                                            <span>{option.label}</span>
                                            {option.description === undefined || option.description === "" ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{option.description}</span>}
                                        </span>
                                    </button>
                                );
                            })}
                            <Input
                                aria-label={`${question.question} 직접 적기`}
                                placeholder="직접 적기"
                                value={others[index] ?? ""}
                                onChange={(event) => setOthers((current) => current.map((text, at) => (at === index ? event.target.value : text)))}
                            />
                        </div>
                    </fieldset>
                );
            })}
            <div className="flex flex-wrap items-center gap-2">
                {note === undefined
                    ? (
                        <>
                            <Button size="sm" disabled={pending || answered === 0} onClick={() => onAnswer(answers)}>답하기</Button>
                            <Button size="sm" variant="ghost" disabled={pending} onClick={() => onAnswer(undefined)}>건너뛰기</Button>
                        </>
                    )
                    : <p role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">{note}</p>}
            </div>
        </Card>
    );
}

/** 답한 뒤의 줄. 질문마다 선택한 답을 적고, 건너뛰었으면 그렇게 적는다 */
export function AnsweredQuestion({ questions, answers, skipped }: { readonly questions: ReadonlyArray<Question>; readonly answers: Answers; readonly skipped: boolean })
{
    return (
        <div data-slot="question-answered" className="flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-[length:var(--ui-text-sm)]">
            {skipped
                ? <p className="text-muted-foreground">질문에 답하지 않고 넘어갔어요.</p>
                : questions.filter((question) => answers[question.question] !== undefined).map((question) => (
                    <p key={question.question}><span className="text-muted-foreground">{question.question}</span> {answers[question.question]}</p>
                ))}
        </div>
    );
}
