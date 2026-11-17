"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { Template, TemplateIssue } from "@os-playground/agents";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { CodeBlock } from "@os-playground/ui/blocks/code-block";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";
import { Download, Layers, MoreHorizontal } from "@os-playground/ui/icons";

import { copyTemplateAction, saveTemplateAction } from "@/app/(app)/_lib/templateActions";
import { DetailFrame, DetailFramePending } from "@/components/config/DetailFrame";
import { VersionBar, type ConfigView } from "@/components/config/VersionBar";
import { paths } from "@/lib/paths";
import { cleanTemplate, issueView, templateLabel, type TemplateTab } from "@/lib/templates";
import type { Sent } from "@/lib/request";
import type { TemplateDetail } from "@/lib/templatesApi";
import { PendingSection } from "@/components/screen/Pending";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../../agents/_components/labels";
import { TemplateConfigTab } from "./TemplateConfigTab";
import { TemplateHistoryTab } from "./TemplateHistoryTab";
import { TemplateMembersTab } from "./TemplateMembersTab";
import { TemplateScheduleTab, TemplateSpaceTab } from "./TemplateScheduleTab";

/**
 * 템플릿 상세. Console 의 에이전트 상세를 따른다: 이동 줄(팀 / 템플릿 / 이름), 머리(이름 · 설명 · 번호 · 마지막 업데이트 · 만든 사람),
 * 「넣기」와 「…」(새 버전으로 저장 · 복제 · 원본 복사), 탭(구성 · 팀원 · 일정 · 공간 템플릿 · 버전 내력).
 *
 * ⚠ 구성 · 팀원 · 일정 · 공간 템플릿은 한 초안을 함께 고친다. 고친 것이 있으면 아래에 저장 줄이 서고, 저장하면 새 버전이 선다.
 * ⚠ 「버전」에서 지난 버전을 선택하면 네 탭이 모두 그 버전을 읽기만 한다. 「원본」은 그 버전의 템플릿 JSON 전체다.
 * ⚠ 「넣기」는 저장한 버전을 넣는다. 저장하지 않은 고침은 넣지 않는다.
 * ⚠ 템플릿을 삭제하는 연산은 DB 에 없어 메뉴에 세우지 않는다.
 */
type Tab = TemplateTab | "history";

const TABS: ReadonlyArray<Tab> = ["config", "members", "schedules", "space", "history"];

const isTab = (value: string): value is Tab => TABS.some((tab) => tab === value);

function Notice({ notice, issues, template, onGo }: { readonly notice: string | null; readonly issues: ReadonlyArray<TemplateIssue>; readonly template: Template; readonly onGo: (tab: TemplateTab) => void })
{
    if (notice === null && issues.length === 0)
    {
        return null;
    }

    return (
        <div role="status" className="flex flex-col gap-1 pt-4 text-[length:var(--ui-text-sm)]">
            {notice === null ? null : <p className="text-muted-foreground">{notice}</p>}
            {issues.length === 0
                ? null
                : (
                    <ul aria-label="고칠 곳" className="flex flex-col gap-1">
                        {issues.map((issue, index) =>
                        {
                            const view = issueView(issue, template);

                            return (
                                <li key={`${issue.at}-${index}`}>
                                    <button type="button" className="text-left text-destructive hover:underline" onClick={() => onGo(view.tab)}>{view.where}: {view.message}</button>
                                </li>
                            );
                        })}
                    </ul>
                )}
        </div>
    );
}

/** 템플릿이 오기 전의 상세. 같은 프레임에 「넣기」와 탭은 그대로, 제목 · 번호와 구성의 자리만 막대로 선다 */
export function TemplateDetailPending()
{
    return (
        <DetailFramePending
            crumbs={[{ label: "사용자 지정", href: paths.skills() }, { label: "템플릿", href: paths.templates("mine") }]}
            icon={<Layers className="size-6 text-muted-foreground" aria-hidden />}
            actions={<Button disabled><Download data-icon="inline-start" aria-hidden />넣기</Button>}
        >
            <Tabs value="config" className="pt-6">
                <TabsList variant="line">
                    <TabsTrigger value="config" disabled>구성</TabsTrigger>
                    <TabsTrigger value="members" disabled>팀원</TabsTrigger>
                    <TabsTrigger value="schedules" disabled>일정</TabsTrigger>
                    <TabsTrigger value="space" disabled>공간 템플릿</TabsTrigger>
                    <TabsTrigger value="history" disabled>버전 기록</TabsTrigger>
                </TabsList>
                <TabsContent value="config"><PendingSection /></TabsContent>
            </Tabs>
        </DetailFramePending>
    );
}

/** 서버가 읽은 템플릿(`teams/templates/_lib/loadTemplates.ts`)을 그린다. 없어졌거나 읽지 못했으면 그 얼굴이 선다 */
export function TemplateDetailScreen({ detail }: { readonly detail: Sent<TemplateDetail> })
{
    if (!detail.ok)
    {
        return detail.status === 404
            ? <EmptyState className="h-full" title="템플릿이 없어요" description="삭제됐거나 다른 조직의 템플릿이에요." action={<Button nativeButton={false} render={<Link href={paths.templates("mine")} />}>템플릿 목록</Button>} />
            : <EmptyState className="h-full" title="템플릿을 읽지 못했어요" description={detail.error} action={<Button nativeButton={false} render={<Link href={paths.templates("mine")} />}>템플릿 목록</Button>} />;
    }

    return <TemplateEditor key={detail.value.template.id} detail={detail.value} />;
}

/**
 * ⚠ 서버가 다시 그려 새 버전이 오면(`record.version` · `updatedAt` 이 바뀌면) 초안과 보던 버전을 새 버전으로 맞춘다. 저장 · 그사이 다른 곳의 고침(409)이 모두 이 길이다.
 *    같은 버전이 다시 오는 것(다른 화면의 신호로 다시 그림)은 쓰던 초안을 건드리지 않는다.
 */
function TemplateEditor({ detail }: { readonly detail: TemplateDetail })
{
    const id = detail.template.id;
    const router = useRouter();
    const [draft, setDraft] = useState<Template>(detail.template.content);
    const [version, setVersion] = useState(detail.template.version);
    const [seen, setSeen] = useState(`${detail.template.version}:${detail.template.updatedAt}`);
    const [view, setView] = useState<ConfigView>("rendered");
    const [tab, setTab] = useState<Tab>("config");
    const [notice, setNotice] = useState<string | null>(null);
    const [issues, setIssues] = useState<ReadonlyArray<TemplateIssue>>([]);
    const [saving, startSaving] = useTransition();
    const now = useNowOnce();

    if (seen !== `${detail.template.version}:${detail.template.updatedAt}`)
    {
        setSeen(`${detail.template.version}:${detail.template.updatedAt}`);
        setDraft(detail.template.content);
        setVersion(detail.template.version);
    }

    const record = detail.template;
    const latest = record.version;
    const readOnly = version !== latest;
    const shown = readOnly ? (detail.versions.find((item) => item.version === version)?.content ?? draft) : draft;
    const dirty = JSON.stringify(draft) !== JSON.stringify(record.content);

    const save = (content: Template): void =>
    {
        startSaving(async () =>
        {
            setIssues([]);

            const sent = await saveTemplateAction(id, cleanTemplate(content), latest);

            if (sent.ok)
            {
                const unchanged = sent.value.version === latest;

                setNotice(unchanged ? "바뀐 것이 없어 버전을 그대로 뒀어요." : `새 버전으로 저장했어요 · v${sent.value.version}`);

                if (unchanged)
                {
                    setDraft(record.content);
                    setVersion(latest);
                }

                return;
            }

            setNotice(sent.status === 409 ? "그사이 다른 곳에서 고쳤어요. 새로 읽었으니 다시 고쳐 주세요." : sent.error);
            setIssues(sent.issues);
        });
    };

    const duplicate = (): void =>
    {
        startSaving(async () =>
        {
            const sent = await copyTemplateAction(cleanTemplate({ ...shown, name: `${shown.name} 사본` }));

            if (sent.ok)
            {
                router.push(paths.template(sent.value.id));

                return;
            }

            setNotice(sent.error);
        });
    };

    const editor = (body: ReactNode): ReactNode => (
        <>
            <VersionBar versions={detail.versions.map((item) => item.version)} version={version} latest={latest} view={view} onVersion={setVersion} onView={setView} />
            {readOnly
                ? (
                    <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted/40 px-4 py-3 text-[length:var(--ui-text-sm)]">
                        지난 버전(v{version})을 보고 있어요. 지난 버전은 고칠 수 없어요.
                        <Button type="button" size="sm" variant="outline" className="ml-auto" disabled={saving} onClick={() => save(shown)}>이 버전으로 되실행하기</Button>
                    </div>
                )
                : null}
            {view === "raw"
                ? <div className="py-4"><CodeBlock size="sm" title={`template v${version}.json`} code={JSON.stringify(shown, null, 2)} /></div>
                : <fieldset key={version} disabled={readOnly} className="flex min-w-0 flex-col">{body}</fieldset>}
            <div className="flex flex-col pb-24">
                <Notice notice={notice} issues={issues} template={shown} onGo={setTab} />
                {dirty && !readOnly
                    ? (
                        <div data-slot="save-bar" className="sticky bottom-0 mt-4 flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-sm">
                            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">저장하지 않은 변경 사항이 있어요.</span>
                            <Button type="button" variant="ghost" className="ml-auto" disabled={saving} onClick={() => { setDraft(record.content); setIssues([]); }}>되실행하기</Button>
                            <Button type="button" disabled={saving} onClick={() => save(draft)}>새 버전으로 저장</Button>
                        </div>
                    )
                    : null}
            </div>
        </>
    );

    return (
        <DetailFrame
            crumbs={[{ label: "사용자 지정", href: paths.skills() }, { label: "템플릿", href: paths.templates("mine") }, { label: record.content.name }]}
            icon={<Layers className="size-6 text-muted-foreground" aria-hidden />}
            title={record.content.name}
            {...(record.content.description === undefined ? {} : { description: record.content.description })}
            id={templateLabel(record.id)}
            updated={since(record.updatedAt, now)}
            actions={
                <>
                    <Button nativeButton={false} render={<Link href={paths.injectTemplate(id)} />}><Download data-icon="inline-start" aria-hidden />넣기</Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem disabled={!dirty || readOnly || saving} onClick={() => save(draft)}>새 버전으로 저장</DropdownMenuItem>
                            <DropdownMenuItem onClick={duplicate}>복제</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(JSON.stringify(shown, null, 2)).catch(() => undefined)}>원본 복사</DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            }
        >
            <Tabs value={tab} onValueChange={(next) =>
            {
                const picked = String(next);

                if (isTab(picked))
                {
                    setTab(picked);
                }
            }} className="pt-6">
                <TabsList variant="line">
                    <TabsTrigger value="config">구성</TabsTrigger>
                    <TabsTrigger value="members">팀원</TabsTrigger>
                    <TabsTrigger value="schedules">일정</TabsTrigger>
                    <TabsTrigger value="space">공간 템플릿</TabsTrigger>
                    <TabsTrigger value="history">버전 기록</TabsTrigger>
                </TabsList>
                <TabsContent value="config">{editor(<TemplateConfigTab shown={shown} readOnly={readOnly} onChange={setDraft} />)}</TabsContent>
                <TabsContent value="members">{editor(<TemplateMembersTab shown={shown} readOnly={readOnly} onChange={setDraft} />)}</TabsContent>
                <TabsContent value="schedules">{editor(<TemplateScheduleTab shown={shown} readOnly={readOnly} onChange={setDraft} />)}</TabsContent>
                <TabsContent value="space">{editor(<TemplateSpaceTab shown={shown} readOnly={readOnly} onChange={setDraft} />)}</TabsContent>
                <TabsContent value="history">
                    <TemplateHistoryTab
                        key={latest}
                        detail={detail}
                        onOpenVersion={(picked) =>
                        {
                            setVersion(picked);
                            setTab("config");
                        }}
                    />
                </TabsContent>
            </Tabs>
        </DetailFrame>
    );
}
