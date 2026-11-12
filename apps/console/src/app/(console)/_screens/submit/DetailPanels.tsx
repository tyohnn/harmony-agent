"use client";

import type { ReactNode } from "react";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";

import type { BundleReadView, CheckView } from "@/lib/store";
import { skillStatus } from "@/lib/submit-form";

/**
 * 제출 화면 왼쪽의 「메타데이터와 스킬」 탭. 패키지 ZIP 이 정한 소개 · 정보 · 스킬을 읽기만 한다. 「MCP」 탭은 `McpTab.tsx` 다.
 *
 * ⚠ 여기 보이는 값은 패키지 ZIP 이 정한다. 고치려면 ZIP 을 고쳐 새 버전으로 올린다.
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

/** 메타데이터 제목 옆의 배지. 그 무리에 고칠 것이 없으면 초록이다 */
function FindingsBadge({ count }: { readonly count: number })
{
    return <StatusBadge tone={count === 0 ? "success" : "danger"} label={count === 0 ? "문제 없음" : `고칠 것 ${count}개`} />;
}

export function MetadataPanel({ read, metadataFindings, checks }: { readonly read: BundleReadView; readonly metadataFindings: number; readonly checks: ReadonlyArray<CheckView> })
{
    return (
        <div className="flex flex-col gap-8 px-6 py-6">
            <section aria-labelledby="metadata-heading" className="flex flex-col gap-4">
                <span className="flex items-center gap-2" data-slot="metadata-findings">
                    <h2 id="metadata-heading" className="text-[length:var(--ui-text-lg)] font-medium">메타데이터</h2>
                    <FindingsBadge count={metadataFindings} />
                </span>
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
                        <Table aria-label="스킬" data-badge-size="sm" className="text-[length:var(--ui-text-sm)]">
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-40">스킬</TableHead>
                                    <TableHead>설명</TableHead>
                                    <TableHead className="w-28 text-right">상태</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {read.skills.map((skill) =>
                                {
                                    const status = skillStatus(skill.path ?? `skills/${skill.name}/SKILL.md`, checks);

                                    return (
                                        <TableRow key={skill.name} data-skill={skill.name}>
                                            <TableCell className="align-top"><code className="font-medium">{skill.name}</code></TableCell>
                                            <TableCell className="whitespace-normal align-top text-muted-foreground">{skill.description}</TableCell>
                                            <TableCell className="align-top text-right"><StatusBadge tone={status.ok ? "success" : "danger"} label={status.label} /></TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    )}
            </section>
            {read.prompts.length === 0
                ? null
                : (
                    <section aria-labelledby="prompts-heading" className="flex flex-col gap-3">
                        <h2 id="prompts-heading" className="text-[length:var(--ui-text-lg)] font-medium">시작 프롬프트</h2>
                        <ul className="flex flex-wrap gap-2">{read.prompts.map((prompt) => <li key={prompt} className="rounded-full border px-3 py-1 text-[length:var(--ui-text-sm)]">{prompt}</li>)}</ul>
                    </section>
                )}
        </div>
    );
}
