"use client";

import { use, useCallback, useEffect, useState, type ReactNode } from "react";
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
import { Cpu, MoreHorizontal, Pencil } from "@os-playground/ui/icons";

import { PACKAGE_MANAGERS } from "@os-playground/agents";

import { DetailFrame, DetailFramePending } from "@/components/config/DetailFrame";
import { PendingSection } from "@/components/screen/Pending";
import { networkLabel, resourcesLabel, vaultLabel } from "@/lib/environments";
import { archiveEnvironment, deleteEnvironment, environmentDetail, type EnvironmentDetail as Detail } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import { useNowOnce } from "@/lib/useNow";

import { since } from "../../_components/labels";
import { MCP_TOGGLE, Section } from "./EnvironmentFields";

/**
 * 환경 하나. Console 의 환경 상세를 따른다: 머리(이름 · 설명 · 번호 · 마지막 업데이트)와 「고치기」 · ⋯(원본 복사 · 보관 · 지우기),
 * 설정(네트워크 · 패키지는 Managed Agents 의 칸, 컴퓨터는 우리 칸) · 원본 · 이 환경을 쓰는 배포.
 *
 * ⚠ 기본 환경은 배포 없는 세션이 늘 가리키므로 보관하거나 지우는 메뉴를 두지 않는다. 보관한 환경은 고치지 못한다.
 * ⚠ 지우기는 가리키는 배포나 세션이 있으면 서버가 409 로 막는다. 그때는 보관을 권한다.
 * ⚠ 원본 복사는 화면에 결과가 보이지 않아서 토스트로 알린다. 클립보드가 없는 창(보안 연결이 아닌 주소)이면 실패로 알린다.
 */
type Pending = "archive" | "delete" | null;

function Row({ label, children }: { readonly label: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-1">
            <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{label}</span>
            <div>{children}</div>
        </div>
    );
}

/** 환경이 오기 전의 상세. 같은 틀에 「고치기」는 그대로, 제목 · 번호와 설정 칸의 자리만 막대로 선다 */
export function EnvironmentDetailPending()
{
    return (
        <DetailFramePending
            crumbs={[{ label: "환경", href: paths.environments() }]}
            icon={<Cpu className="size-6 text-muted-foreground" aria-hidden />}
            actions={<Button variant="outline" disabled><Pencil data-icon="inline-start" aria-hidden />고치기</Button>}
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
    const [error, setError] = useState<string | null>(null);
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

    const { environment, deployments } = detail;
    const networking = environment.config.networking;
    const archived = environment.archivedAt !== undefined;
    const packages = PACKAGE_MANAGERS.filter((manager) => (environment.config.packages?.[manager] ?? []).length > 0);
    const raw = { name: environment.name, ...(environment.description === undefined ? {} : { description: environment.description }), config: environment.config, computer: environment.computer };

    const copyRaw = (): void =>
    {
        void Promise.resolve()
            .then(() => navigator.clipboard.writeText(JSON.stringify(raw, null, 2)))
            .then(() => toast.add({ title: "원본을 복사했어요" }), () => toast.add({ title: "원본을 복사하지 못했어요", type: "error" }));
    };

    // ⚠ 대화 상자의 오른쪽 단추(`AlertDialogAction`)는 닫는 단추가 아니라서 누르면 직접 닫는다
    const confirm = (): void =>
    {
        setError(null);
        setPending(null);

        if (pending === "archive")
        {
            void archiveEnvironment(id).then((sent) => (sent.ok ? load() : setError(sent.error)));
        }

        if (pending === "delete")
        {
            void deleteEnvironment(id).then((sent) => (sent.ok ? router.push(paths.environments()) : setError(sent.error)));
        }
    };

    return (
        <DetailFrame
            crumbs={[{ label: "환경", href: paths.environments() }, { label: environment.name }]}
            icon={<Cpu className="size-6 text-muted-foreground" aria-hidden />}
            title={environment.name}
            {...(environment.description === undefined ? {} : { description: environment.description })}
            id={`env_${environment.id.replace(/-/g, "").slice(0, 24)}`}
            updated={since(environment.updatedAt, now)}
            actions={
                <>
                    {archived ? null : <Button variant="outline" nativeButton={false} render={<Link href={paths.editEnvironment(id)} />}><Pencil data-icon="inline-start" aria-hidden />고치기</Button>}
                    <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="더 보기" />}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={copyRaw}>원본 복사</DropdownMenuItem>
                            {environment.isDefault || archived ? null : <DropdownMenuItem onClick={() => setPending("archive")}>보관하기</DropdownMenuItem>}
                            {environment.isDefault ? null : <DropdownMenuItem variant="destructive" onClick={() => setPending("delete")}>지우기</DropdownMenuItem>}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </>
            }
        >
            <div className="flex flex-wrap gap-2 pt-4">
                {environment.isDefault ? <Badge variant="secondary">기본</Badge> : null}
                {archived ? <Badge variant="outline">보관됨</Badge> : null}
            </div>
            {error === null ? null : <p role="alert" className="pt-4 text-destructive">{error}</p>}

            <Section title="네트워크">
                <Row label="제한">{networkLabel(environment.config)}</Row>
                {networking.type === "limited"
                    ? (
                        <>
                            <Row label="허용 호스트">
                                {(networking.allowed_hosts ?? []).length === 0
                                    ? <span className="text-muted-foreground">없음</span>
                                    : <ul aria-label="허용 호스트" className="font-mono text-[length:var(--ui-text-sm)]">{(networking.allowed_hosts ?? []).map((host) => <li key={host}>{host}</li>)}</ul>}
                            </Row>
                            <Row label="패키지 관리자 허용">{networking.allow_package_managers === true ? "허용" : "허용 안 함"}</Row>
                            <Row label={MCP_TOGGLE}>{networking.allow_mcp_servers === true ? "허용" : "허용 안 함"}</Row>
                        </>
                    )
                    : null}
            </Section>

            <Section title="패키지">
                {packages.length === 0
                    ? <span className="text-muted-foreground">없음</span>
                    : packages.map((manager) => <Row key={manager} label={manager}><span className="font-mono text-[length:var(--ui-text-sm)]">{(environment.config.packages?.[manager] ?? []).join(", ")}</span></Row>)}
            </Section>

            <Section title="컴퓨터">
                <Row label="사양">{resourcesLabel(environment.computer.resources)}</Row>
                <Row label="앱 자격 증명">{vaultLabel(environment.computer.app_credentials)}</Row>
            </Section>

            <Section title="원본">
                <pre className="overflow-x-auto rounded-md bg-muted/50 p-3 font-mono text-[length:var(--ui-text-xs)]">{JSON.stringify(raw, null, 2)}</pre>
            </Section>

            <Section title="이 환경을 쓰는 배포">
                {deployments.length === 0
                    ? <span className="text-muted-foreground">아직 없어요.</span>
                    : (
                        <ul aria-label="이 환경을 쓰는 배포" className="flex flex-col gap-1">
                            {deployments.map((deployment) => (
                                <li key={deployment.id} className="flex items-center gap-2">
                                    <Link href={paths.agent(deployment.agentId)} className="hover:underline">{deployment.name}</Link>
                                    {deployment.status === "archived" ? <Badge variant="outline">보관됨</Badge> : deployment.status === "paused" ? <Badge variant="outline">일시 중지됨</Badge> : null}
                                </li>
                            ))}
                        </ul>
                    )}
            </Section>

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
