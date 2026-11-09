"use client";

import type { ReactNode } from "react";

import type { BundleReadView } from "@/lib/store";

/**
 * 제출 화면 왼쪽의 「메타데이터와 스킬」 탭. 묶음 ZIP 이 정한 소개 · 정보 · 스킬을 읽기만 한다. 「MCP」 탭은 `McpTab.tsx` 다.
 *
 * ⚠ 여기 보이는 값은 묶음 ZIP 이 정한다. 고치려면 ZIP 을 고쳐 새 버전으로 올린다.
 */
function Row({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 break-words">{children}</dd>
        </div>
    );
}

function Url({ href }: { readonly href: string | undefined })
{
    return href === undefined ? <span className="text-muted-foreground">없음</span> : <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-4">{href}</a>;
}

export function MetadataPanel({ read }: { readonly read: BundleReadView })
{
    return (
        <div className="flex flex-col gap-8 px-6 py-6">
            <section aria-labelledby="metadata-heading" className="flex flex-col gap-4">
                <h2 id="metadata-heading" className="text-[length:var(--ui-text-lg)] font-medium">메타데이터</h2>
                <div className="flex flex-col gap-1">
                    <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">소개</span>
                    <p className="whitespace-pre-line text-[length:var(--ui-text-sm)]">{read.longDescription ?? read.description ?? "소개가 없어요."}</p>
                </div>
                <dl aria-label="앱 정보" className="grid gap-x-8 gap-y-3 text-[length:var(--ui-text-sm)] md:grid-cols-2">
                    <Row label="개발자">{read.developerName ?? "없음"}</Row>
                    <Row label="웹사이트"><Url href={read.websiteUrl} /></Row>
                    <Row label="패키지 이름"><code>{read.appId}</code></Row>
                    <Row label="지원 메일">{read.supportEmail === undefined ? <span className="text-muted-foreground">없음</span> : <a href={`mailto:${read.supportEmail}`} className="underline underline-offset-4">{read.supportEmail}</a>}</Row>
                    <Row label="카테고리">{read.category ?? "없음"}</Row>
                    <Row label="처리방침"><Url href={read.privacyPolicyUrl} /></Row>
                    <Row label="권한">{read.permissions.length === 0 ? "없음" : read.permissions.join(", ")}</Row>
                    <Row label="이용약관"><Url href={read.termsUrl} /></Row>
                </dl>
            </section>
            <section aria-labelledby="skills-heading" className="flex flex-col gap-3">
                <h2 id="skills-heading" className="text-[length:var(--ui-text-lg)] font-medium">스킬</h2>
                {read.skills.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">스킬이 없어요.</p>
                    : (
                        <ul aria-label="스킬" className="flex flex-col divide-y rounded-xl border">
                            {read.skills.map((skill) => (
                                <li key={skill.name} className="flex flex-col gap-0.5 px-4 py-3 text-[length:var(--ui-text-sm)]">
                                    <code className="font-medium">{skill.name}</code>
                                    <span className="text-muted-foreground">{skill.description}</span>
                                </li>
                            ))}
                        </ul>
                    )}
            </section>
            {read.prompts.length === 0
                ? null
                : (
                    <section aria-labelledby="prompts-heading" className="flex flex-col gap-3">
                        <h2 id="prompts-heading" className="text-[length:var(--ui-text-lg)] font-medium">시작 말</h2>
                        <ul className="flex flex-wrap gap-2">{read.prompts.map((prompt) => <li key={prompt} className="rounded-full border px-3 py-1 text-[length:var(--ui-text-sm)]">{prompt}</li>)}</ul>
                    </section>
                )}
        </div>
    );
}
