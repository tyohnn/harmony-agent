"use client";

import type { ReactNode } from "react";
import Link from "next/link";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Blocks, FileText } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";
import { introductionText, permissionLabel } from "@/lib/templates";
import type { PlanView } from "@/lib/templatesApi";

/**
 * 넣기 › 계획 보기. 넣으면 무엇이 생기는지를 한 장으로 보인다: 팀(이름 · 칸을 채운 목적) · 팀원(역할 · 정의 · 모델 · 일정) · 승인자 · 팀 공간 템플릿 · 빠진 앱 ·
 * 그대로 남는 자리표시 · 팀 채널에 올라갈 소개.
 *
 * ⚠ 빠진 앱은 넣기를 막지 않는다. 앱 화면으로 가는 「설치하기」를 함께 둔다.
 * ⚠ 선언하지 않은 자리표시는 틀린 것이 아닐 수 있다(에이전트가 채울 자리표시). 그대로 남는다고만 알린다.
 */
function Block({ title, children }: { readonly title: string; readonly children: ReactNode })
{
    return (
        <section aria-label={title} className="flex flex-col gap-3 border-b border-border py-6 last:border-b-0">
            <h3 className="font-medium">{title}</h3>
            {children}
        </section>
    );
}

export function PlanReview({ plan }: { readonly plan: PlanView })
{
    const lead = plan.members.find((member) => member.lead);

    return (
        <div className="flex flex-col">
            <Block title="팀">
                <p><span className="font-medium">{plan.team.name}</span> · 팀원 {plan.members.length}명{lead === undefined ? "" : ` · 팀 코디네이터 ${lead.role}`}</p>
                <dl className="grid gap-x-4 gap-y-1 text-[length:var(--ui-text-sm)] sm:grid-cols-[auto_minmax(0,1fr)]">
                    <dt className="text-muted-foreground">목적</dt>
                    <dd>{plan.team.purpose === "" ? "없음" : plan.team.purpose}</dd>
                    {plan.projectPurpose === ""
                        ? null
                        : (
                            <>
                                <dt className="text-muted-foreground">프로젝트의 목적</dt>
                                <dd>{plan.projectPurpose}</dd>
                            </>
                        )}
                </dl>
            </Block>

            <Block title="팀원">
                <Table aria-label="넣을 팀원">
                    <TableHeader>
                        <TableRow>
                            <TableHead>역할</TableHead>
                            <TableHead>정의</TableHead>
                            <TableHead>모델</TableHead>
                            <TableHead>일정</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {plan.members.map((member) => (
                            <TableRow key={member.key}>
                                <TableCell><span className="flex items-center gap-2">{member.role}{member.lead ? <Badge variant="secondary">팀 코디네이터</Badge> : null}</span></TableCell>
                                <TableCell>{member.name}</TableCell>
                                <TableCell className="font-mono text-[length:var(--ui-text-sm)]">{member.model}</TableCell>
                                <TableCell className="text-[length:var(--ui-text-sm)] whitespace-normal text-muted-foreground">
                                    {member.schedule === undefined ? (member.initialMessage === undefined ? "없음" : "지금 실행할 때 첫 메시지") : <span className="font-mono">{`${member.schedule.expression} · ${member.schedule.timezone}`}</span>}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </Block>

            {plan.approvers.length === 0
                ? null
                : (
                    <Block title="승인자">
                        <ul className="flex flex-col gap-1">
                            {plan.approvers.map((approver) => <li key={approver.slot}><span className="text-muted-foreground">{approver.label}</span> · {approver.name}</li>)}
                        </ul>
                    </Block>
                )}

            <Block title="팀 공간 템플릿">
                {plan.spaceFiles.length === 0
                    ? <p className="text-muted-foreground">템플릿 파일이 없어요.</p>
                    : (
                        <ul aria-label="쓸 템플릿 파일" className="flex flex-col gap-1">
                            {plan.spaceFiles.map((path) => <li key={path} className="flex items-center gap-2"><FileText className="size-4 text-muted-foreground" aria-hidden /><span className="font-mono text-[length:var(--ui-text-sm)]">{path}</span></li>)}
                        </ul>
                    )}
            </Block>

            <Block title="필요한 앱">
                {plan.missingApps.length === 0
                    ? <p className="text-muted-foreground">필요한 앱이 모두 있어요.</p>
                    : (
                        <>
                            <p className="text-muted-foreground">이 앱 없이도 넣을 수 있어요. 넣은 뒤에 설치하면 팀원이 써요.</p>
                            <ul aria-label="빠진 앱" className="flex flex-col gap-2">
                                {plan.missingApps.map((app) => (
                                    <li key={app.appId} className="flex flex-wrap items-center gap-3 rounded-md border border-border px-3 py-2">
                                        <Blocks className="size-4 text-muted-foreground" aria-hidden />
                                        <span className="font-mono">{app.appId}</span>
                                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                            {app.installed ? "더 줄 권한" : "설치 안 함"} · {app.permissions.map(permissionLabel).join(", ")}
                                        </span>
                                        <Button variant="outline" size="sm" className="ml-auto" nativeButton={false} render={<Link href={paths.apps()} />}>설치하기</Button>
                                    </li>
                                ))}
                            </ul>
                        </>
                    )}
            </Block>

            {plan.unknownPlaceholders.length === 0
                ? null
                : (
                    <Block title="그대로 남는 자리표시">
                        <p className="text-muted-foreground">채울 칸에 없는 자리표시예요. 에이전트가 채울 자리표시가 아니면 템플릿을 고쳐 주세요.</p>
                        <ul className="flex flex-col gap-1">
                            {plan.unknownPlaceholders.map((placeholder, index) => (
                                <li key={`${placeholder.at}-${index}`} className="text-[length:var(--ui-text-sm)]"><span className="font-mono">{`{{${placeholder.name}}}`}</span> · <span className="text-muted-foreground">{placeholder.at}</span></li>
                            ))}
                        </ul>
                    </Block>
                )}

            <Block title="팀 채널의 소개">
                <ul aria-label="소개" className="flex flex-col gap-3">
                    {plan.introductions.map((intro) => (
                        <li key={intro.key} className="flex flex-col gap-0.5">
                            <span className="font-medium">{intro.name}</span>
                            <span className="whitespace-pre-wrap text-[length:var(--ui-text-sm)] text-muted-foreground">{introductionText(intro)}</span>
                        </li>
                    ))}
                </ul>
            </Block>
        </div>
    );
}
