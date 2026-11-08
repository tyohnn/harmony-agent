"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@os-playground/ui/components/table";
import { Layers } from "@os-playground/ui/icons";

import { PendingTableRows } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { listTemplates, type TemplateRow } from "@/lib/templatesApi";
import { useNowOnce } from "@/lib/useNow";
import { ErrorText } from "@/components/screen/ErrorText";

import { since } from "../../../agents/_components/labels";

/**
 * 팀 › 템플릿. 조직이 만든 팀 템플릿의 목록이다. 줄을 누르면 그 템플릿의 상세(구성 · 팀원 · 일정 · 공간 틀 · 판 내력)로 간다.
 *
 * ⚠ 템플릿은 팀에서 만든다(팀 설정의 「이 팀으로 템플릿 만들기」). 빈 템플릿을 여기서 만들지 않는다. 팀원이 없는 템플릿은 넣을 수 없다.
 * ⚠ 실물 화면이 없어 모양은 에이전트 목록(Console)을 따랐다(`docs/findings.md`).
 */
export function TemplatesList()
{
    const router = useRouter();
    const [templates, setTemplates] = useState<ReadonlyArray<TemplateRow> | undefined | null>(null);
    const now = useNowOnce();

    useEffect(() =>
    {
        void listTemplates().then(setTemplates);
    }, []);

    return (
        <ScreenFrame title="템플릿">
            {templates === undefined
                    ? <ErrorText>템플릿 목록을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                    : templates?.length === 0
                        ? (
                            <EmptyState
                                media={<Layers className="size-6" aria-hidden />}
                                title="아직 템플릿이 없어요"
                                description="팀 설정에서 그 팀으로 템플릿을 만들 수 있어요."
                                action={<Button nativeButton={false} render={<Link href={paths.teams()} />}>모든 팀 보기</Button>}
                            />
                        )
                        : (
                            <Table aria-label="템플릿" aria-busy={templates === null || undefined}>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>이름</TableHead>
                                        <TableHead>팀원</TableHead>
                                        <TableHead>버전</TableHead>
                                        <TableHead>마지막 업데이트</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody data-reveal={templates === null ? undefined : ""}>
                                    {templates === null ? <PendingTableRows columns={4} /> : templates.map((template) => (
                                        <TableRow key={template.id} className="cursor-pointer" onClick={() => router.push(paths.template(template.id))}>
                                            <TableCell>
                                                <span className="flex flex-col">
                                                    <Link href={paths.template(template.id)} className="font-medium hover:underline">{template.name}</Link>
                                                    {template.description === undefined ? null : <span className="line-clamp-1 text-[length:var(--ui-text-sm)] text-muted-foreground">{template.description}</span>}
                                                </span>
                                            </TableCell>
                                            <TableCell>{template.members}명</TableCell>
                                            <TableCell>v{template.version}</TableCell>
                                            <TableCell className="text-muted-foreground">{since(template.updatedAt, now)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
        </ScreenFrame>
    );
}
