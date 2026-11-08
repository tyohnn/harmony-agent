"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { toast } from "@os-playground/ui/components/toast";
import { Building, Cpu, MoreHorizontal } from "@os-playground/ui/icons";

import { DetailFrame, DetailFramePending } from "@/components/config/DetailFrame";
import { PendingSection } from "@/components/screen/Pending";
import { hostingLabel } from "@/lib/environmentsMetadata";
import { archiveEnvironment, deleteEnvironment, environmentDetail, type EnvironmentDetail as Detail } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../_components/labels";
import { EnvironmentDetailBody, rawOf } from "./EnvironmentDetailBody";
import { HostingIcon } from "./EnvironmentSections";

/**
 * 환경 하나. Console 의 환경 상세를 따른다: 머리(호스팅 아이콘 · 이름과 「클라우드」 · 「조직」 꼬리표 · 설명 · 번호 · 마지막 업데이트)와 ⋯(원본 복사 · 보관 · 지우기),
 * 그 아래는 만들기와 같은 단락을 그 자리에서 고치는 양식이다(`EnvironmentDetailBody`). 고치면 아래에 저장 띠가 뜬다. 옛 고치기 주소는 이 화면으로 온다.
 *
 * ⚠ 기본 환경은 배포 없는 세션이 늘 가리키므로 보관하거나 지우는 메뉴를 두지 않는다. 보관한 환경은 양식이 꺼지고 「보관됨」 꼬리표가 붙는다.
 * ⚠ 지우기는 가리키는 배포나 세션이 있으면 서버가 409 로 막는다. 그때는 보관을 권한다.
 * ⚠ 원본 복사는 화면에 결과가 보이지 않아서 토스트로 알린다. 클립보드가 없는 창(보안 연결이 아닌 주소)이면 실패로 알린다.
 * ⚠ 조직 꼬리표는 모든 환경에 붙는다. 환경은 조직의 것이고 사람 개인의 것이 없다.
 */
type Pending = "archive" | "delete" | null;

/** 환경이 오기 전의 상세. 같은 틀에 ⋯ 단추는 그대로, 제목 · 번호와 설정 칸의 자리만 막대로 선다 */
export function EnvironmentDetailPending()
{
    return (
        <DetailFramePending
            crumbs={[{ label: "환경", href: paths.environments() }]}
            icon={<Cpu className="size-6 text-muted-foreground" aria-hidden />}
            actions={<Button variant="ghost" size="icon" aria-label="더 보기" disabled><MoreHorizontal aria-hidden /></Button>}
        >
            <PendingSection blocks={3} />
        </DetailFramePending>
    );
}

export function EnvironmentDetail({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const [detail, setDetail] = useState<Detail | null | undefined>(null);
    const [pending, setPending] = useState<Pending>(null);
    const now = useNowOnce();

    const load = useCallback(() => void environmentDetail(id).then(setDetail), [id]);

    useEffect(() =>
    {
        load();
    }, [load]);

    if (detail === null)
    {
        return <EnvironmentDetailPending />;
    }

    if (detail === undefined)
    {
        return <EmptyState className="h-full" title="환경을 찾을 수 없어요" action={<Button nativeButton={false} render={<Link href={paths.environments()} />}>환경 목록 보기</Button>} />;
    }

    const { environment } = detail;
    const archived = environment.archivedAt !== undefined;

    const copyRaw = (): void =>
    {
        void Promise.resolve()
            .then(() => navigator.clipboard.writeText(JSON.stringify(rawOf(environment), null, 2)))
            .then(() => toast.add({ title: "원본을 복사했어요" }), () => toast.add({ title: "원본을 복사하지 못했어요", type: "error" }));
    };

    // ⚠ 대화 상자의 오른쪽 단추(`AlertDialogAction`)는 닫는 단추가 아니라서 누르면 직접 닫는다
    const confirm = (): void =>
    {
        setPending(null);

        if (pending === "archive")
        {
            void archiveEnvironment(id).then((sent) => (sent.ok ? (toast.add({ title: "환경을 보관했어요", type: "success" }), load()) : toast.add({ title: "보관하지 못했어요", description: sent.error, type: "error" })));
        }

        if (pending === "delete")
        {
            void deleteEnvironment(id).then((sent) => (sent.ok ? (toast.add({ title: "환경을 지웠어요", type: "success" }), router.push(paths.environments())) : toast.add({ title: "지우지 못했어요", description: sent.error, type: "error" })));
        }
    };

    return (
        <DetailFrame
            crumbs={[{ label: "환경", href: paths.environments() }, { label: environment.name }]}
            icon={<HostingIcon hosting={environment.hosting} className="size-6 text-muted-foreground" />}
            title={
                <>
                    {environment.name}
                    <Badge variant="outline">{hostingLabel(environment.hosting)}</Badge>
                    <Badge variant="outline"><Building data-icon="inline-start" aria-hidden />조직</Badge>
                    {environment.isDefault ? <Badge variant="secondary">기본</Badge> : null}
                    {archived ? <Badge variant="outline">보관됨</Badge> : null}
                </>
            }
            {...(environment.description === undefined ? {} : { description: environment.description })}
            id={`env_${environment.id.replace(/-/g, "").slice(0, 24)}`}
            updated={since(environment.updatedAt, now)}
            actions={
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={copyRaw}>원본 복사</DropdownMenuItem>
                        {environment.isDefault || archived ? null : <DropdownMenuItem onClick={() => setPending("archive")}>보관하기</DropdownMenuItem>}
                        {environment.isDefault ? null : <DropdownMenuItem variant="destructive" onClick={() => setPending("delete")}>지우기</DropdownMenuItem>}
                    </DropdownMenuContent>
                </DropdownMenu>
            }
        >
            <EnvironmentDetailBody key={environment.updatedAt} detail={detail} onSaved={(saved) => setDetail({ ...detail, environment: saved })} />

            <AlertDialog open={pending !== null} onOpenChange={(open) => setPending(open ? pending : null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{pending === "delete" ? "환경을 지울까요?" : "환경을 보관할까요?"}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {pending === "delete" ? "지운 환경은 되살릴 수 없어요." : "보관하면 고칠 수 없고 새 배포에서 고를 수 없어요. 이미 쓰는 배포는 그대로 돌아요."}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>닫기</AlertDialogCancel>
                        <AlertDialogAction variant={pending === "delete" ? "destructive" : "default"} onClick={confirm}>{pending === "delete" ? "지우기" : "보관하기"}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </DetailFrame>
    );
}
