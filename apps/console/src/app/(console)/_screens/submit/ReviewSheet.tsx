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
import { caseMissing, firstMissingStep, NEGATIVE_CASES, POSITIVE_CASES, REVIEW_STEPS, stepMissing, supportingOf, videoProblem, type Packaged, type ReviewCase, type ReviewForm, type StepId } from "@/lib/submit-form";

/**
 * 리뷰 정보 시트. ChatGPT 의 제출처럼 네 단계(나라와 번역 · 테스트 케이스 · 실패 테스트 케이스 · 보조 자료)를 위의 단계 표시로 오가고,
 * 아래에서 이전 · 저장 · 다음을 누른다. 어느 단계든 바로 누를 수 있다.
 *
 * ⚠ 나라 · 번역 · 케이스는 묶음 ZIP 이 정해 읽기만 한다. 릴리스 노트 · 데모 영상도 ZIP 에 있으면 읽기만 하고, 없을 때만 적어 리뷰 초안으로 저장한다.
 * ⚠ 리뷰 계정은 저장하지 않는다. 「심사 요청하기」로 낼 때 함께 보내 봉인한다.
 */
interface ReviewSheetProps
{
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly packaged: Packaged;
    readonly form: ReviewForm;
    readonly onChange: (form: ReviewForm) => void;
    readonly step: StepId;
    readonly onStep: (step: StepId) => void;
    readonly onSave: () => void;
    readonly saving: boolean;
    readonly note: string | null;
}

const ZIP_NOTE = { title: "읽기만 하는 칸은 묶음 ZIP 이 정해요", description: "바꾸려면 묶음 ZIP 을 고쳐 새 버전으로 올려 주세요." };

function StepBar({ packaged, form, step, onStep }: { readonly packaged: Packaged; readonly form: ReviewForm; readonly step: StepId; readonly onStep: (step: StepId) => void })
{
    return (
        <ol aria-label="리뷰 정보 단계" className="grid grid-cols-4">
            {REVIEW_STEPS.map((entry, index) =>
            {
                const missing = stepMissing(packaged, form, entry.id);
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
                        {missing ? <Badge variant="destructive">빠진 것이 있어요</Badge> : null}
                    </li>
                );
            })}
        </ol>
    );
}

function ReadOnly({ id, label, value, multiline = false }: { readonly id: string; readonly label: string; readonly value: string | undefined; readonly multiline?: boolean })
{
    return (
        <Field>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            {multiline
                ? <Textarea id={id} rows={2} readOnly value={value ?? ""} placeholder="비어 있어요" />
                : <Input id={id} readOnly value={value ?? ""} placeholder="비어 있어요" />}
        </Field>
    );
}

function CaseTabs({ kind, label, cases, count }: { readonly kind: "positive" | "negative"; readonly label: string; readonly cases: ReadonlyArray<ReviewCase>; readonly count: number })
{
    if (cases.length === 0)
    {
        return <ErrorText size="sm">묶음 ZIP 에 {label}가 없어요. plugin.json 의 extensions.com.openai.review.test_cases 에 {count}개를 적어 주세요.</ErrorText>;
    }

    return (
        <div className="flex flex-col gap-2">
            {cases.length === count ? null : <ErrorText size="sm">{label}는 꼭 {count}개여야 해요(지금 {cases.length}개).</ErrorText>}
            <Tabs defaultValue={0} className="rounded-xl border">
                <TabsList variant="line" aria-label={label} className="w-full justify-start overflow-x-auto border-b px-4">
                    {cases.map((entry, index) => (
                        <TabsTrigger key={index} value={index} data-case-tab={`${kind}-${index}`} className="flex-none gap-1.5 px-2 py-3 text-[length:var(--ui-text-sm)]">
                            {label} {index + 1}
                            {caseMissing(entry, kind) === undefined ? <CircleCheck aria-label="채움" className="size-4 text-success" /> : <TriangleAlert aria-label="빠짐" className="size-4 text-destructive" />}
                        </TabsTrigger>
                    ))}
                </TabsList>
                {cases.map((entry, index) => (
                    <TabsContent key={index} value={index} className="flex flex-col gap-4 p-4">
                        <ReadOnly id={`${kind}-${index}-description`} label="시나리오" value={entry.description} />
                        <ReadOnly id={`${kind}-${index}-prompt`} label="말" value={entry.prompt} />
                        {kind === "positive"
                            ? (
                                <>
                                    <ReadOnly id={`${kind}-${index}-tool`} label="불릴 도구" value={entry.tool} />
                                    <ReadOnly id={`${kind}-${index}-expected`} label="기대 결과" value={entry.expected} multiline />
                                </>
                            )
                            : null}
                        {caseMissing(entry, kind) === undefined ? null : <ErrorText size="sm">{caseMissing(entry, kind)} 칸이 비어 있어요.</ErrorText>}
                    </TabsContent>
                ))}
            </Tabs>
        </div>
    );
}

function Heading({ children }: { readonly children: string })
{
    return <h3 id="step-heading" className="text-[length:var(--ui-text-md)] font-medium">{children}</h3>;
}

function Lead({ children }: { readonly children: string })
{
    return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{children}</p>;
}

function CountriesStep({ packaged }: { readonly packaged: Packaged })
{
    const translations = Object.entries(packaged.publication.translations);

    return (
        <section aria-labelledby="step-heading" className="flex flex-col gap-4">
            <Heading>1. 나라와 번역</Heading>
            <div className="flex flex-col gap-3 rounded-xl border p-4">
                <h4 className="font-medium">받을 나라</h4>
                {packaged.publication.countries.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)]">모든 나라</p>
                    : <ul aria-label="받을 나라" className="flex flex-wrap gap-1.5">{packaged.publication.countries.map((code) => <li key={code}><Badge variant="secondary">{code}</Badge></li>)}</ul>}
                <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">묶음 ZIP 이 정해요. 바꾸려면 새 ZIP 을 올려 주세요.</p>
            </div>
            <div className="flex flex-col gap-3 rounded-xl border p-4">
                <span className="flex items-center gap-2"><h4 className="font-medium">번역</h4><Badge variant="secondary">선택</Badge></span>
                {translations.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">번역이 없어요.</p>
                    : (
                        <ul aria-label="번역" className="flex flex-col divide-y">
                            {translations.map(([locale, entry]) => (
                                <li key={locale} className="flex flex-col gap-0.5 py-2 text-[length:var(--ui-text-sm)]">
                                    <span className="font-medium">{locale}{entry.subtitle === undefined ? "" : ` · ${entry.subtitle}`}</span>
                                    {entry.description === undefined ? null : <span className="whitespace-pre-line text-muted-foreground">{entry.description}</span>}
                                </li>
                            ))}
                        </ul>
                    )}
            </div>
        </section>
    );
}

function SupportingStep({ packaged, form, onChange }: { readonly packaged: Packaged; readonly form: ReviewForm; readonly onChange: (form: ReviewForm) => void })
{
    const supporting = supportingOf(packaged, form);
    const video = videoProblem(supporting.videoUrl);

    return (
        <section aria-labelledby="step-heading" className="flex flex-col gap-4">
            <Heading>4. 보조 자료</Heading>
            <Lead>테스트 케이스와 기능을 보여 주는 영상을 붙여 주세요. 영상은 밖에 공유하지 않아요. 릴리스 노트는 앱을 쓰는 사람에게 보여요.</Lead>
            <Field>
                <FieldLabel htmlFor="video-url">데모 영상 주소</FieldLabel>
                <Input id="video-url" value={supporting.videoUrl} readOnly={supporting.videoFromZip} onChange={(event) => onChange({ ...form, videoUrl: event.target.value })} placeholder="https://" aria-invalid={video !== undefined} />
                {video === undefined ? null : <ErrorText size="sm">{video}</ErrorText>}
                {supporting.videoFromZip ? <FieldDescription>묶음 ZIP 이 정했어요.</FieldDescription> : null}
            </Field>
            <Field>
                <FieldLabel htmlFor="release-notes">릴리스 노트</FieldLabel>
                <Textarea id="release-notes" rows={3} value={supporting.releaseNotes} readOnly={supporting.releaseNotesFromZip} onChange={(event) => onChange({ ...form, releaseNotes: event.target.value })} placeholder="첫 버전이에요." aria-invalid={supporting.releaseNotes.trim() === ""} />
                {supporting.releaseNotes.trim() === "" ? <ErrorText size="sm">릴리스 노트를 적어 주세요.</ErrorText> : null}
                {supporting.releaseNotesFromZip ? <FieldDescription>묶음 ZIP 이 정했어요.</FieldDescription> : null}
            </Field>
            <Field>
                <FieldLabel htmlFor="review-account">리뷰 계정 (선택)</FieldLabel>
                <Textarea id="review-account" rows={3} value={form.account} onChange={(event) => onChange({ ...form, account: event.target.value })} placeholder="아이디 · 비밀번호 · 로그인 순서" />
                <FieldDescription>봉인해 두고 심사자에게만 보여요. 저장하지 않고 심사를 요청할 때 함께 보내요.</FieldDescription>
            </Field>
        </section>
    );
}

function StepBody({ packaged, form, step, onChange }: { readonly packaged: Packaged; readonly form: ReviewForm; readonly step: StepId; readonly onChange: (form: ReviewForm) => void })
{
    switch (step)
    {
        case "countries":
            return <CountriesStep packaged={packaged} />;
        case "positive":
            return (
                <section aria-labelledby="step-heading" className="flex flex-col gap-4">
                    <Heading>2. 테스트 케이스</Heading>
                    <Lead>심사자가 MCP 서버를 해 볼 케이스예요. 꼭 5개이고, 앱이 맡는 주요 쓰임새를 고루 담아 그대로 돌릴 수 있게 적어 주세요.</Lead>
                    <CaseTabs kind="positive" label="테스트 케이스" cases={packaged.positive} count={POSITIVE_CASES} />
                </section>
            );
        case "negative":
            return (
                <section aria-labelledby="step-heading" className="flex flex-col gap-4">
                    <Heading>3. 실패 테스트 케이스</Heading>
                    <Lead>앱이 불리면 안 되는 말 꼭 3개예요. 모델이 앱과 상관있다고 잘못 여길 만한 말이면 좋아요. 앱이 불리는 때가 더 정확해져요.</Lead>
                    <CaseTabs kind="negative" label="실패 케이스" cases={packaged.negative} count={NEGATIVE_CASES} />
                </section>
            );
        case "supporting":
            return <SupportingStep packaged={packaged} form={form} onChange={onChange} />;
    }
}

export function ReviewSheet({ open, onOpenChange, packaged, form, onChange, step, onStep, onSave, saving, note }: ReviewSheetProps)
{
    const at = REVIEW_STEPS.findIndex((entry) => entry.id === step);
    const missing = firstMissingStep(packaged, form);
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
                        <StepBar packaged={packaged} form={form} step={step} onStep={onStep} />
                        <Callout title={ZIP_NOTE.title} description={ZIP_NOTE.description} />
                        <StepBody packaged={packaged} form={form} step={step} onChange={onChange} />
                    </div>
                </div>
                <SheetFooter className="flex-row items-center gap-2 border-t px-6 py-4">
                    {previous === undefined ? null : <Button variant="outline" onClick={() => onStep(previous.id)}>이전</Button>}
                    <span className="ml-auto flex items-center gap-2">
                        {note === null ? null : <span role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">{note}</span>}
                        <Button variant={next === undefined ? "default" : "outline"} onClick={onSave} disabled={saving}>저장</Button>
                        {next === undefined ? null : <Button onClick={() => onStep(next.id)}>다음</Button>}
                    </span>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
}
