"use client";

import { Fragment, use, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { Template, TemplateIssue, TemplateVariable } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { Stepper } from "@os-playground/blocks/stepper";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ConfigField } from "@/components/config/ConfigSection";
import { FormScreenPending } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { fieldIssue, firstBlockedStep, issuesForStep, issueView, WIZARD_STEPS, type WizardStep } from "@/lib/templates";
import { inject, injectContext, planInjection, templateDetail, type InjectContext, type InjectDraft, type PlanView, type TemplateDetail } from "@/lib/templatesApi";
import { ErrorText } from "@/components/screen/ErrorText";

import { PlanReview } from "./PlanReview";

/**
 * 템플릿 넣기. 네 걸음이다: 조직(넣을 조직 · 판 · 팀 이름) → 채울 칸 → 승인자 → 계획 보기. 「넣기」를 누르면 팀이 서고, 그 팀의 채널로
 * 가면 넣은 팀원이 자기를 소개한 메시지가 서 있다(넣기 창구가 올린다).
 *
 * ⚠ 걸음을 넘길 때마다 창구에 계획을 묻는다. 채울 칸의 검사는 도메인의 `renderTemplate` 이 하고, 이 화면은 그 걸음의 고칠 곳만 칸 아래에 적는다.
 * ⚠ 넣을 조직은 지금 창의 조직 하나지만 고르는 칸을 그대로 세운다. 조직이 여럿이 되면 이 칸이 고른다.
 * ⚠ 고른 판의 채울 칸으로 값을 다시 채운다. 이름이 같은 칸은 적은 값을 그대로 둔다.
 */
const valuesFor = (template: Template, kept: Readonly<Record<string, string>>): Readonly<Record<string, string>> =>
    Object.fromEntries(template.variables.map((variable) => [variable.name, kept[variable.name] ?? variable.default ?? ""]));

function ValueInput({ variable, value, onChange }: { readonly variable: TemplateVariable; readonly value: string; readonly onChange: (value: string) => void })
{
    switch (variable.kind)
    {
        case "choice":
            return (
                <NativeSelect className="w-full" value={value} onChange={(event) => onChange(event.target.value)}>
                    {variable.required && value !== "" ? null : <NativeSelectOption value="">고르지 않기</NativeSelectOption>}
                    {(variable.options ?? []).map((option) => <NativeSelectOption key={option} value={option}>{option}</NativeSelectOption>)}
                </NativeSelect>
            );
        case "list":
            return <Textarea rows={3} value={value} onChange={(event) => onChange(event.target.value)} />;
        case "url":
            return <Input inputMode="url" placeholder="예: https://example.com" value={value} onChange={(event) => onChange(event.target.value)} />;
        case "text":
            return <Input value={value} onChange={(event) => onChange(event.target.value)} />;
    }
}

function Problem({ text }: { readonly text: string | undefined })
{
    return text === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-destructive">{text}</p>;
}

/** 템플릿을 읽는 동안의 넣기 마법사. 경로의 템플릿 이름과 단계 자리가 막대로 선다 */
export function InjectWizardPending()
{
    return <FormScreenPending crumbs={["팀", "템플릿", undefined, "넣기"]} title="템플릿 넣기" width="max-w-3xl" />;
}

export function InjectWizard({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const [detail, setDetail] = useState<TemplateDetail | undefined | null>(null);
    const [context, setContext] = useState<InjectContext | undefined>(undefined);
    const [draft, setDraft] = useState<InjectDraft | null>(null);
    const [step, setStep] = useState(0);
    const [issues, setIssues] = useState<ReadonlyArray<TemplateIssue>>([]);
    const [plan, setPlan] = useState<PlanView | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() =>
    {
        void Promise.all([templateDetail(id), injectContext(id)]).then(([sent, found]) =>
        {
            setContext(found);

            if (!sent.ok)
            {
                setDetail(sent.status === 404 ? undefined : null);

                return;
            }

            const { template } = sent.value;

            setDetail(sent.value);
            setDraft({ tenantId: found?.organizations[0]?.id ?? "", version: template.version, teamName: template.content.name, values: valuesFor(template.content, {}), approvers: {} });
        });
    }, [id]);

    if (detail === undefined)
    {
        return <EmptyState className="h-full" title="템플릿이 없어요" description="지워졌거나 다른 조직의 템플릿이에요." action={<Button nativeButton={false} render={<Link href={paths.templates()} />}>템플릿 목록</Button>} />;
    }

    if (detail === null || draft === null)
    {
        return <InjectWizardPending />;
    }

    const template = detail.versions.find((item) => item.version === draft.version)?.content ?? detail.template.content;
    const current: WizardStep = WIZARD_STEPS[step]?.key ?? "target";
    const shownIssues = issuesForStep(current, issues);
    const go = (target: WizardStep): void => setStep(Math.max(WIZARD_STEPS.findIndex((item) => item.key === target), 0));

    const next = (): void =>
    {
        setBusy(true);
        setError(null);
        void planInjection(id, draft).then((sent) =>
        {
            setBusy(false);

            if (sent.ok)
            {
                setIssues([]);
                setPlan(sent.value);
                setStep((at) => Math.min(at + 1, WIZARD_STEPS.length - 1));

                return;
            }

            if (sent.issues.length === 0)
            {
                setError(sent.error);

                return;
            }

            setPlan(null);

            const blocked = firstBlockedStep(sent.issues);
            const upcoming = WIZARD_STEPS[step + 1]?.key;

            // ⚠ 다음 걸음의 고칠 곳(아직 고르지 않은 승인자)은 그 걸음에 가서 고친다. 닿기 전에 문구를 먼저 띄우지 않으려고 고칠 곳을 비운다.
            //    지금 걸음이나 그 앞에 고칠 곳이 있으면 거기 선다
            if (blocked !== undefined && WIZARD_STEPS.findIndex((item) => item.key === blocked) <= step)
            {
                setIssues(sent.issues);
                go(blocked);
            }
            else if (upcoming !== undefined && upcoming !== "review")
            {
                setIssues([]);
                setStep(step + 1);
            }
            else
            {
                setIssues(sent.issues);
                go(blocked ?? "review");
            }
        });
    };

    const submit = (): void =>
    {
        setBusy(true);
        setError(null);
        void inject(id, draft).then((sent) =>
        {
            if (sent.ok)
            {
                router.push(paths.team(sent.value.teamId));

                return;
            }

            setBusy(false);
            setError(sent.error);
            setIssues(sent.issues);

            const blocked = firstBlockedStep(sent.issues);

            if (blocked !== undefined)
            {
                go(blocked);
            }
        });
    };

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <nav aria-label="이동 경로" className="flex min-w-0 items-center gap-2 text-[length:var(--ui-text-sm)]">
                    {[{ label: "사용자 지정", href: paths.skills() }, { label: "템플릿", href: paths.templates() }, { label: detail.template.content.name, href: paths.template(id) }].map((crumb) => (
                        <Fragment key={crumb.href}>
                            <Link href={crumb.href} className="shrink-0 text-muted-foreground hover:text-foreground">{crumb.label}</Link>
                            <span className="text-muted-foreground">/</span>
                        </Fragment>
                    ))}
                    <span>넣기</span>
                </nav>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">
                    <h1 className="text-[length:var(--ui-text-2xl)] font-semibold">템플릿 넣기</h1>
                    <Stepper
                        steps={WIZARD_STEPS.map((item) => ({ id: item.key, label: item.label }))}
                        current={step}
                        onStepPress={(_item, index) => setStep(index)}
                    />

                    <section aria-label={WIZARD_STEPS[step]?.label ?? ""} className="flex flex-col gap-5">
                        {current === "target"
                            ? (
                                <>
                                    <ConfigField label="넣을 조직">
                                        <NativeSelect className="w-full" value={draft.tenantId} onChange={(event) => setDraft({ ...draft, tenantId: event.target.value })}>
                                            {(context?.organizations ?? []).map((organization) => <NativeSelectOption key={organization.id} value={organization.id}>{organization.name}</NativeSelectOption>)}
                                        </NativeSelect>
                                    </ConfigField>
                                    <ConfigField label="버전">
                                        <NativeSelect
                                            className="w-full"
                                            value={String(draft.version)}
                                            onChange={(event) =>
                                            {
                                                const version = Number(event.target.value);
                                                const picked = detail.versions.find((item) => item.version === version)?.content ?? template;

                                                setDraft({ ...draft, version, values: valuesFor(picked, draft.values) });
                                            }}
                                        >
                                            {[...detail.versions].sort((left, right) => right.version - left.version).map((item) => (
                                                <NativeSelectOption key={item.version} value={String(item.version)}>{item.version === detail.template.version ? `v${item.version} 최신` : `v${item.version}`}</NativeSelectOption>
                                            ))}
                                        </NativeSelect>
                                    </ConfigField>
                                    <ConfigField label="팀 이름"><Input value={draft.teamName} onChange={(event) => setDraft({ ...draft, teamName: event.target.value })} /></ConfigField>
                                    <Problem text={fieldIssue(issues, "teamName", template) ?? fieldIssue(issues, "by", template)} />
                                </>
                            )
                            : null}

                        {current === "values"
                            ? (template.variables.length === 0
                                ? <p className="text-muted-foreground">채울 칸이 없어요.</p>
                                : template.variables.map((variable) => (
                                    <div key={variable.name} className="flex flex-col gap-1.5">
                                        <ConfigField label={variable.label} optional={!variable.required}>
                                            <ValueInput variable={variable} value={draft.values[variable.name] ?? ""} onChange={(value) => setDraft({ ...draft, values: { ...draft.values, [variable.name]: value } })} />
                                        </ConfigField>
                                        {variable.description === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{variable.description}</p>}
                                        <Problem text={fieldIssue(issues, `variables.${variable.name}`, template)} />
                                    </div>
                                )))
                            : null}

                        {current === "approvers"
                            ? (template.approvals.length === 0
                                ? <p className="text-muted-foreground">승인 자리가 없어요.</p>
                                : template.approvals.map((slot) => (
                                    <div key={slot.key} className="flex flex-col gap-1.5">
                                        <ConfigField label={slot.label}>
                                            <NativeSelect
                                                className="w-full"
                                                value={draft.approvers[slot.key] ?? ""}
                                                onChange={(event) =>
                                                {
                                                    const { [slot.key]: _old, ...rest } = draft.approvers;

                                                    setDraft({ ...draft, approvers: event.target.value === "" ? rest : { ...rest, [slot.key]: event.target.value } });
                                                }}
                                            >
                                                <NativeSelectOption value="">사람 고르기</NativeSelectOption>
                                                {(context?.organizations.find((organization) => organization.id === draft.tenantId)?.people ?? context?.people ?? []).map((person) => <NativeSelectOption key={person.userId} value={person.userId}>{person.name}</NativeSelectOption>)}
                                            </NativeSelect>
                                        </ConfigField>
                                        {slot.description === undefined ? null : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{slot.description}</p>}
                                        <Problem text={fieldIssue(issues, `approvals.${slot.key}`, template)} />
                                    </div>
                                )))
                            : null}

                        {current === "review"
                            ? (plan === null
                                ? (
                                    <ul aria-label="고칠 곳" className="flex flex-col gap-1">
                                        {shownIssues.map((issue, index) =>
                                        {
                                            const view = issueView(issue, template);

                                            return <li key={`${issue.at}-${index}`} className="text-destructive">{view.where}: {view.message}</li>;
                                        })}
                                    </ul>
                                )
                                : <PlanReview plan={plan} />)
                            : null}
                    </section>

                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}

                    <div className="flex items-center gap-2 border-t border-border pt-4">
                        <Button variant="ghost" nativeButton={false} render={<Link href={paths.template(id)} />}>닫기</Button>
                        <div className="ml-auto flex gap-2">
                            {step === 0 ? null : <Button type="button" variant="outline" disabled={busy} onClick={() => setStep(step - 1)}>이전</Button>}
                            {current === "review"
                                ? <Button type="button" disabled={busy || plan === null} onClick={submit}>넣기</Button>
                                : <Button type="button" disabled={busy} onClick={next}>다음</Button>}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
