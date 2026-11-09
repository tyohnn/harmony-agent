"use client";

import { Callout } from "@os-playground/blocks/callout";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@os-playground/ui/components/radio-group";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ErrorText } from "@/components/screen/ErrorText";
import { accountProblem, type AccountForm } from "@/lib/submit-form";

/**
 * 리뷰 정보 시트의 「리뷰 계정」 단계(ChatGPT 의 Reviewer credentials 와 같다). 심사자가 앱에 들어가 연결하고 테스트 케이스를 돌릴 데모 계정이다.
 *
 * ⚠ 비밀번호는 저장하면 커널이 봉인하고 다시 내보내지 않는다. 저장된 비밀번호가 있으면 칸은 비어 있고 「저장됨」으로 알리며, 비워 두면 그대로 둔다.
 * ⚠ 메일 방식은 심사용 메일(`reviewEmail`)이 정해져 있을 때만 선다.
 */
interface AccountStepProps
{
    readonly account: AccountForm;
    readonly reviewEmail: string | undefined;
    /** 저장한 계정의 봉인을 풀지 못했다(열쇠가 바뀌었다). 다시 적어야 한다 */
    readonly unreadable: boolean;
    readonly onChange: (account: AccountForm) => void;
}

function Text({ id, label, value, onChange, placeholder, hint, type = "text" }: { readonly id: string; readonly label: string; readonly value: string; readonly onChange: (value: string) => void; readonly placeholder?: string; readonly hint?: string; readonly type?: "text" | "password" })
{
    return (
        <Field>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Input id={id} type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} autoComplete="off" />
            {hint === undefined ? null : <FieldDescription>{hint}</FieldDescription>}
        </Field>
    );
}

export function AccountStep({ account, reviewEmail, unreadable, onChange }: AccountStepProps)
{
    const problem = accountProblem(account);
    const set = (patch: Partial<AccountForm>): void => onChange({ ...account, ...patch });

    return (
        <section aria-labelledby="step-heading" className="flex flex-col gap-4">
            <h3 id="step-heading" className="text-[length:var(--ui-text-md)] font-medium">2. 리뷰 계정</h3>
            {unreadable ? <ErrorText size="sm">저장한 리뷰 계정을 읽지 못했어요. 다시 적어 주세요.</ErrorText> : null}
            <Field>
                <FieldLabel id="account-method">로그인 방식</FieldLabel>
                <RadioGroup aria-labelledby="account-method" value={account.method} onValueChange={(value) => set({ method: value === "email" ? "email" : "password" })} className="flex flex-col gap-3">
                    <label className="flex items-start gap-2 text-[length:var(--ui-text-sm)]">
                        <RadioGroupItem value="password" aria-label="아이디와 비밀번호" />
                        <span>아이디와 비밀번호</span>
                    </label>
                    {reviewEmail === undefined
                        ? null
                        : (
                            <label className="flex items-start gap-2 text-[length:var(--ui-text-sm)]">
                                <RadioGroupItem value="email" aria-label="메일로 로그인" />
                                <span className="flex flex-col gap-0.5">
                                    <span>메일로 로그인 ({reviewEmail})</span>
                                    <span className="text-muted-foreground">이 메일을 데모 워크스페이스에 초대해 주세요.</span>
                                </span>
                            </label>
                        )}
                </RadioGroup>
            </Field>
            {account.method === "email"
                ? (
                    <label className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                        <Checkbox checked={account.invited} onCheckedChange={(checked) => set({ invited: checked === true })} aria-label="심사용 메일을 데모 워크스페이스에 초대했어요" />
                        심사용 메일을 데모 워크스페이스에 초대했어요
                    </label>
                )
                : (
                    <>
                        <Text id="account-login-url" label="로그인 주소" value={account.loginUrl} onChange={(loginUrl) => set({ loginUrl })} placeholder="https://" />
                        <Text id="account-tenant" label="워크스페이스 (선택)" value={account.tenant} onChange={(tenant) => set({ tenant })} />
                        <Text id="account-username" label="아이디" value={account.username} onChange={(username) => set({ username })} placeholder="예: reviewer@example.com" />
                        <Text id="account-password" label="비밀번호" type="password" value={account.password} onChange={(password) => set({ password })} placeholder={account.hasPassword ? "저장했어요. 바꾸려면 새로 적어 주세요" : "데모 계정의 비밀번호"} />
                        <Field>
                            <FieldLabel htmlFor="account-steps">로그인 순서 (선택)</FieldLabel>
                            <Textarea id="account-steps" rows={3} value={account.steps} onChange={(event) => set({ steps: event.target.value })} placeholder="예: 1. 로그인 주소로 들어가요 2. 앱을 연결해요" />
                        </Field>
                    </>
                )}
            {problem === undefined ? null : <ErrorText size="sm">{problem}</ErrorText>}
            <Callout title="심사 전용 데모 계정을 써 주세요" description="실사용자의 계정이나 실데이터는 쓰지 마세요." />
        </section>
    );
}
