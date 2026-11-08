"use client";

import { Alert, AlertDescription } from "@os-playground/ui/components/alert";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Globe, Info, Monitor } from "@os-playground/ui/icons";

import { HOSTINGS, type Hosting } from "@os-playground/agents";

import { FieldError, invalidProps } from "@/components/form/FieldError";
import { issuesAt, issueText, type EnvironmentForm } from "@/lib/environments";
import { hostingLabel, type MetadataFormIssues } from "@/lib/environmentsMetadata";

import { MetadataFields } from "./EnvironmentMetadataFields";
import { EnvVarFields, NetworkSecretFields } from "./EnvironmentSecretsFields";
import { RepositoryFields } from "./RepositoryFields";
import { Choice, ComputerFields, Field, NetworkFields, PackageFields, Section, type FormChange, type Issues } from "./EnvironmentFields";

/**
 * 환경 양식의 단락 전부. 만들기와 상세(그 자리에서 고치기)가 같은 단락을 쓴다: 일반(호스팅 · 이름 · 설명) · 네트워크 · 패키지 · 환경 변수 ·
 * 네트워크 시크릿 · 메타데이터 · 저장소 · 컴퓨터.
 *
 * ⚠ **호스팅은 만들 때만 고른다.** 상세(`hostingLocked`)에서는 글로만 보이고 「만든 뒤에는 바꿀 수 없어요」가 붙는다.
 * ⚠ 직접 호스팅이면 네트워크와 패키지 단락이 사라진다(Console 과 같다). 그 칸은 직접 호스팅에서는 쓰지 않는다.
 * ⚠ **지금 컴퓨터(로컬 어댑터)는 호스팅 · 네트워크 · 패키지 · 사양 · 앱 자격 증명 · 비밀을 지키지 않고 기록만 한다.** 양식 맨 위 한 곳에서만 알린다.
 */
const HOSTING_OPTIONS = HOSTINGS.map((value) => ({ value, label: hostingLabel(value) }));

export const HOSTING_LOCKED = "만든 뒤에는 바꿀 수 없어요"; // ux-writing: Console 의 「Can't be changed after creation」

export function HostingIcon({ hosting, className }: { readonly hosting: Hosting; readonly className?: string })
{
    return hosting === "cloud" ? <Globe className={className} aria-hidden /> : <Monitor className={className} aria-hidden />;
}

/** 양식의 맨 위 안내 한 곳. 로컬 어댑터가 기록만 한다는 말은 여기에만 둔다 */
export function LocalLimitNotice()
{
    return (
        <Alert className="mt-4">
            <Info aria-hidden />
            <AlertDescription>적은 설정은 아직 기록만 하고 지키지 않아요. 호스팅도 기록만 해요.</AlertDescription>
        </Alert>
    );
}

/** 비밀을 바꿀 수 없는 사람에게 단락 위에 서는 한 줄. 소유자와 만든 사람만 바꾼다(2026-11-08) */
export const SECRETS_LOCKED = "조직 소유자와 이 환경을 만든 사람만 바꿀 수 있어요.";

export function EnvironmentSections({ form, issues, metadataIssues, apps, hostingLocked, secretsLocked = false, onChange }: {
    readonly form: EnvironmentForm;
    readonly issues: Issues;
    /** 보내기 전에 잰 메타데이터 줄의 고칠 곳. 서버가 돌려준 것은 `issues` 로 합쳐 보인다 */
    readonly metadataIssues: MetadataFormIssues;
    readonly apps: ReadonlyArray<{ readonly id: string; readonly name: string }>;
    readonly hostingLocked: boolean;
    /** 비밀 두 단락을 읽기만 한다. 이름 · 호스트는 보이고 값은 처음부터 보이지 않는다 */
    readonly secretsLocked?: boolean;
    readonly onChange: FormChange;
})
{
    const nameIssues = issuesAt(issues, "name");
    const descriptionIssues = issuesAt(issues, "description");
    const cloud = form.hosting === "cloud";
    // 서버가 줄 차례(`metadata.2`)로 돌려준 고칠 곳도 줄 아래에 보인다. 보내기 전에 잰 것이 먼저다
    const rowIssues = new Map(metadataIssues.rows);

    for (const issue of issues)
    {
        const index = issue.at.startsWith("metadata.") ? Number(issue.at.slice("metadata.".length)) : Number.NaN;

        if (Number.isInteger(index) && !rowIssues.has(index))
        {
            rowIssues.set(index, issueText(issue));
        }
    }

    const total = metadataIssues.total ?? (issues.some((issue) => issue.at === "metadata") ? issuesAt(issues, "metadata")[0] : undefined);

    return (
        <>
            <LocalLimitNotice />

            <Section title="일반" description="이 환경이 무엇이고 어디서 도는지 적어요.">
                <div className="flex flex-col gap-1.5">
                    <span className="font-medium">호스팅</span>
                    {hostingLocked
                        ? <p className="flex items-center gap-2"><HostingIcon hosting={form.hosting} className="size-4 text-muted-foreground" />{hostingLabel(form.hosting)}<span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{HOSTING_LOCKED}</span></p>
                        : (
                            <>
                                <Choice label="호스팅" value={form.hosting} options={HOSTING_OPTIONS} onChange={(hosting) => onChange({ hosting })} />
                                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{HOSTING_LOCKED}</span>
                            </>
                        )}
                    {issuesAt(issues, "hosting").map((issue) => <FieldError key={issue} id="environment-hosting-error">{issue}</FieldError>)}
                </div>
                <Field label="이름">
                    <Input aria-label="환경 이름" placeholder="예: 파이썬 분석" value={form.name} onChange={(event) => onChange({ name: event.target.value })} {...invalidProps("environment-name-error", nameIssues[0])} />
                    {nameIssues.map((issue) => <FieldError key={issue} id="environment-name-error">{issue}</FieldError>)}
                </Field>
                <Field label="설명" optional>
                    <Textarea aria-label="설명" rows={2} value={form.description} onChange={(event) => onChange({ description: event.target.value })} {...invalidProps("environment-description-error", descriptionIssues[0])} />
                    {descriptionIssues.map((issue) => <FieldError key={issue} id="environment-description-error">{issue}</FieldError>)}
                </Field>
            </Section>

            {cloud
                ? (
                    <>
                        <Section title="네트워크" source="Managed Agents" description="컴퓨터가 요청을 보낼 수 있는 곳이에요.">
                            <NetworkFields form={form} issues={issues} onChange={onChange} />
                        </Section>
                        <Section title="패키지" source="Managed Agents" description="컴퓨터를 띄울 때 미리 설치해요. 여럿이면 쉼표로 나눠요.">
                            <PackageFields form={form} issues={issues} onChange={onChange} />
                        </Section>
                    </>
                )
                : null}

            <fieldset disabled={secretsLocked} className="min-w-0 border-0 p-0">
                <Section title="환경 변수" source="OS Playground" description="이 환경을 쓰는 모든 대화에서 에이전트가 읽을 수 있어요. 저장한 값은 다시 보이지 않아요.">
                    {secretsLocked ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">{SECRETS_LOCKED}</p> : null}
                    <EnvVarFields rows={form.envVars} issues={issues} onChange={(envVars) => onChange({ envVars })} />
                </Section>

                <Section title="네트워크 시크릿" source="OS Playground" description="적은 호스트로 가는 요청에만 붙여요. 에이전트에게는 보이지 않아요.">
                    <NetworkSecretFields rows={form.networkSecrets} issues={issues} onChange={(networkSecrets) => onChange({ networkSecrets })} />
                </Section>
            </fieldset>

            <Section title="메타데이터" description="내가 정리하려고 적는 열쇠와 값이에요. 에이전트에게는 보이지 않아요.">
                <MetadataFields rows={form.metadata} issues={{ rows: rowIssues, ...(total === undefined ? {} : { total }) }} onChange={(metadata) => onChange({ metadata })} />
            </Section>

            <Section title="저장소" source="OS Playground" description="에이전트의 작업 폴더가 처음 설 때 이 저장소로 채워져요.">
                <RepositoryFields form={form} issues={issues} onChange={onChange} />
            </Section>

            <Section title="컴퓨터" source="OS Playground">
                <ComputerFields form={form} apps={apps} issues={issues} onChange={onChange} />
            </Section>
        </>
    );
}
