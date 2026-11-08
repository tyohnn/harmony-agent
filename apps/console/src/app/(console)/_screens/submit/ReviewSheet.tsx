"use client";

import { Callout } from "@os-playground/blocks/callout";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@os-playground/ui/components/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Textarea } from "@os-playground/ui/components/textarea";
import { CircleCheck, TriangleAlert } from "@os-playground/ui/icons";
import { cn } from "@os-playground/ui/lib/utils";

import { ErrorText } from "@/components/screen/ErrorText";
import { caseFilled, firstMissingStep, REVIEW_STEPS, stepMissing, type ReviewCase, type ReviewForm, type StepId } from "@/lib/submit-form";

/**
 * 리뷰 정보 시트. ChatGPT 의 제출처럼 네 단계(테스트 케이스 · 실패 테스트 케이스 · 보조 자료 · 리뷰 계정)를 위의 단계 표시로 오가고,
 * 아래에서 이전 · 저장 · 다음을 누른다. 어느 단계든 바로 누를 수 있다.
 *
 * ⚠ 저장은 이 브라우저에만 남는다(리뷰 계정은 빼고). 심사자에게는 「심사 요청하기」로 낼 때 전해진다.
 */
interface ReviewSheetProps
{
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly form: ReviewForm;
    readonly onChange: (form: ReviewForm) => void;
    readonly step: StepId;
    readonly onStep: (step: StepId) => void;
    readonly onSave: () => void;
    readonly saved: boolean;
}

function StepBar({ form, step, onStep }: { readonly form: ReviewForm; readonly step: StepId; readonly onStep: (step: StepId) => void })
{
    return (
        <ol aria-label="리뷰 정보 단계" className="grid grid-cols-4">
            {REVIEW_STEPS.map((entry, index) =>
            {
                const missing = stepMissing(form, entry.id);
                const current = entry.id === step;

                return (
                    <li key={entry.id} data-step={entry.id} data-missing={missing} className="relative flex flex-col items-center gap-2 text-center">
                        {index === REVIEW_STEPS.length - 1 ? null : <span aria-hidden className="absolute top-3 left-1/2 h-px w-full bg-border" />}
                        <button
                            type="button"
                            aria-current={current ? "step" : undefined}
                            onClick={() => onStep(entry.id)}
                            className="group relative flex flex-col items-center gap-2 rounded-md px-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        >
                            <span className={cn("flex size-6 items-center justify-center rounded-full bg-background", current ? "ring-2 ring-primary/40" : "")}>
                                {missing ? <TriangleAlert className="size-5 text-destructive" /> : <CircleCheck className="size-5 text-primary" />}
                            </span>
                            <span className={cn("text-[length:var(--ui-text-xs)] group-hover:underline", current ? "font-medium text-foreground" : "text-muted-foreground")}>{entry.label}</span>
                        </button>
                        {missing && entry.id !== "account" ? <Badge variant="destructive">빠진 것이 있어요</Badge> : null}
                    </li>
                );
            })}
        </ol>
    );
}

function CaseTabs({ kind, label, cases, onChange }: { readonly kind: "positive" | "negative"; readonly label: string; readonly cases: ReadonlyArray<ReviewCase>; readonly onChange: (cases: ReadonlyArray<ReviewCase>) => void })
{
    const set = (index: number, key: keyof ReviewCase, value: string): void => onChange(cases.map((entry, at) => (at === index ? { ...entry, [key]: value } : entry)));

    return (
        <Tabs defaultValue={0} className="rounded-xl border">
            <TabsList variant="line" aria-label={label} className="w-full justify-start overflow-x-auto border-b px-4">
                {cases.map((entry, index) => (
                    <TabsTrigger key={index} value={index} data-case-tab={`${kind}-${index}`} className="flex-none gap-1.5 px-2 py-3">
                        {label} {index + 1}
                        {caseFilled(entry) ? <CircleCheck aria-label="채움" className="size-4 text-success" /> : null}
                    </TabsTrigger>
                ))}
            </TabsList>
            {cases.map((entry, index) => (
                <TabsContent key={index} value={index} className="flex flex-col gap-4 p-4">
                    <Field>
                        <FieldLabel htmlFor={`${kind}-${index}-prompt`}>시나리오</FieldLabel>
                        <Input id={`${kind}-${index}-prompt`} value={entry.prompt} onChange={(event) => set(index, "prompt", event.target.value)} placeholder="사람이 하는 말" />
                    </Field>
                    {kind === "positive"
                        ? (
                            <Field>
                                <FieldLabel htmlFor={`${kind}-${index}-tool`}>불릴 도구</FieldLabel>
                                <Input id={`${kind}-${index}-tool`} value={entry.tool} onChange={(event) => set(index, "tool", event.target.value)} placeholder="list_cards, add_card" />
                            </Field>
                        )
                        : null}
                    <Field>
                        <FieldLabel htmlFor={`${kind}-${index}-expected`}>기대 결과</FieldLabel>
                        <Textarea id={`${kind}-${index}-expected`} rows={2} value={entry.expected} onChange={(event) => set(index, "expected", event.target.value)} placeholder={kind === "positive" ? "보여야 할 것" : "앱을 부르지 않고 어떻게 답해야 하는지"} />
                    </Field>
                </TabsContent>
            ))}
        </Tabs>
    );
}

function StepBody({ form, step, onChange }: { readonly form: ReviewForm; readonly step: StepId; readonly onChange: (form: ReviewForm) => void })
{
    switch (step)
    {
        case "positive":
            return (
                <section aria-labelledby="step-heading" className="flex flex-col gap-4">
                    <h3 id="step-heading" className="text-[length:var(--ui-text-md)] font-medium">1. 테스트 케이스</h3>
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">MCP 서버가 잘 도는지 심사자가 해 볼 케이스를 꼭 5개 적어 주세요. 앱이 맡는 주요 쓰임새를 고루 담고, 케이스를 그대로 돌리는 데 필요한 것을 모두 적어 주세요.</p>
                    <CaseTabs kind="positive" label="테스트 케이스" cases={form.positive} onChange={(positive) => onChange({ ...form, positive })} />
                </section>
            );
        case "negative":
            return (
                <section aria-labelledby="step-heading" className="flex flex-col gap-4">
                    <h3 id="step-heading" className="text-[length:var(--ui-text-md)] font-medium">2. 실패 테스트 케이스</h3>
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">앱이 불리면 안 되는 말을 꼭 3개 적어 주세요. 모델이 앱과 상관있다고 잘못 여길 만한 말이면 좋아요. 앱이 불리는 때가 더 정확해져요.</p>
                    <CaseTabs kind="negative" label="실패 케이스" cases={form.negative} onChange={(negative) => onChange({ ...form, negative })} />
                </section>
            );
        case "supporting":
        {
            const badVideo = form.videoUrl.trim() !== "" && !form.videoUrl.trim().startsWith("https://");

            return (
                <section aria-labelledby="step-heading" className="flex flex-col gap-4">
                    <h3 id="step-heading" className="text-[length:var(--ui-text-md)] font-medium">3. 보조 자료</h3>
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">테스트 케이스와 기능을 보여 주는 영상을 붙여 주세요. 영상은 밖에 공유하지 않아요. 릴리스 노트는 앱을 쓰는 사람에게 보여요.</p>
                    <Field>
                        <FieldLabel htmlFor="video-url">데모 영상 주소 (선택)</FieldLabel>
                        <Input id="video-url" value={form.videoUrl} onChange={(event) => onChange({ ...form, videoUrl: event.target.value })} placeholder="https://" aria-invalid={badVideo} />
                        {badVideo ? <ErrorText size="sm">영상 주소는 https:// 로 시작해야 해요.</ErrorText> : null}
                    </Field>
                    <Field>
                        <FieldLabel htmlFor="release-notes">릴리스 노트</FieldLabel>
                        <Textarea id="release-notes" rows={3} value={form.releaseNotes} onChange={(event) => onChange({ ...form, releaseNotes: event.target.value })} placeholder="첫 버전이에요." aria-invalid={form.releaseNotes.trim() === ""} />
                        {form.releaseNotes.trim() === "" ? <ErrorText size="sm">릴리스 노트를 적어 주세요.</ErrorText> : null}
                    </Field>
                </section>
            );
        }
        case "account":
            return (
                <section aria-labelledby="step-heading" className="flex flex-col gap-4">
                    <h3 id="step-heading" className="text-[length:var(--ui-text-md)] font-medium">4. 리뷰 계정</h3>
                    <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">로그인해야 쓰는 앱이면 심사자가 들어갈 계정을 적어 주세요. 추가 인증 없이 들어가는 계정이어야 해요.</p>
                    <Field>
                        <FieldLabel htmlFor="review-account">리뷰 계정 (선택)</FieldLabel>
                        <Textarea id="review-account" rows={3} value={form.account} onChange={(event) => onChange({ ...form, account: event.target.value })} placeholder="아이디 · 비밀번호 · 로그인 순서" />
                        <FieldDescription>봉인해 두고 심사자에게만 보여요. 저장해도 이 브라우저에 남지 않아요.</FieldDescription>
                    </Field>
                </section>
            );
    }
}

export function ReviewSheet({ open, onOpenChange, form, onChange, step, onStep, onSave, saved }: ReviewSheetProps)
{
    const at = REVIEW_STEPS.findIndex((entry) => entry.id === step);
    const missing = firstMissingStep(form);
    const missingLabel = REVIEW_STEPS.find((entry) => entry.id === missing)?.label;
    const previous = REVIEW_STEPS[at - 1];
    const next = REVIEW_STEPS[at + 1];

    return (
        <Sheet open={open} onOpenChange={(value) => onOpenChange(value)}>
            <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
                <SheetHeader className="gap-2 px-6 pt-6">
                    <SheetTitle>리뷰 정보</SheetTitle>
                    <SheetDescription>{missingLabel === undefined ? "다 채웠어요. 심사를 요청할 수 있어요." : `${missingLabel}에 빠진 것이 있어요.`}</SheetDescription>
                </SheetHeader>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <div className="flex flex-col gap-8 px-6 py-6">
                        <StepBar form={form} step={step} onStep={onStep} />
                        <Callout title="적은 것은 이 브라우저에 저장돼요" description="리뷰 계정은 저장하지 않아요. 심사 요청하기를 눌러야 심사자에게 전해져요." />
                        <StepBody form={form} step={step} onChange={onChange} />
                    </div>
                </div>
                <SheetFooter className="flex-row items-center gap-2 border-t px-6 py-4">
                    {previous === undefined ? null : <Button variant="outline" onClick={() => onStep(previous.id)}>이전</Button>}
                    <span className="ml-auto flex items-center gap-2">
                        {saved ? <span role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">저장했어요</span> : null}
                        <Button variant={next === undefined ? "default" : "outline"} onClick={onSave}>저장</Button>
                        {next === undefined ? null : <Button onClick={() => onStep(next.id)}>다음</Button>}
                    </span>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
}
