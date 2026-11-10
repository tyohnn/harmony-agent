"use client";

import { use, useCallback, useEffect, useState } from "react";

import { Alert, AlertDescription } from "@os-playground/ui/components/alert";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@os-playground/ui/components/alert-dialog";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";

import { ErrorText } from "@/components/screen/ErrorText";
import { PendingSection } from "@/components/screen/Pending";
import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { DeleteResult, GithubStatus, repositoryKey, RepositoryList, resultMessage } from "@/lib/github";
import { paths } from "@/lib/paths";
import { read, send } from "@/lib/request";

/**
 * 사용자 지정 › 깃허브(2026-11-08). 조직의 깃허브 앱 설치와 그 설치가 닿는 저장소. 소유자는 설치하고 풀며, 구성원은 저장소만 본다.
 * 환경 양식의 「저장소」 칸이 이 목록에서 고른다.
 *
 * ⚠ 「설치하기」는 창구(`/api/github/install`)로 문서를 옮긴다. 깃허브의 설치 화면을 거쳐 콜백이 `?result=` 로 돌려준다.
 * ⚠ 여기서 푸는 것은 이 조직이 그 설치를 쓰지 않게 하는 것이다. 깃허브에 설치된 앱은 깃허브에서 지운다.
 */
export function GithubScreen({ searchParams }: { readonly searchParams: Promise<{ result?: string }> })
{
    const { result } = use(searchParams);
    const notice = resultMessage(result ?? null);
    const [status, setStatus] = useState<GithubStatus | null | undefined>(undefined);
    const [list, setList] = useState<RepositoryList | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);

    const load = useCallback(async (): Promise<void> =>
    {
        const next = await read(GithubStatus, paths.githubApi());

        setStatus(next ?? null);
        setList(next?.installation === undefined ? undefined : await read(RepositoryList, paths.githubRepositoriesApi()));
    }, []);

    useEffect(() =>
    {
        void load();
    }, [load]);

    const remove = async (): Promise<void> =>
    {
        const sent = await send(DeleteResult, paths.githubApi(), { method: "DELETE" });

        setError(sent.ok ? null : sent.error);
        await load();
    };

    if (status === undefined)
    {
        return <ScreenFrame title="깃허브"><PendingSection /></ScreenFrame>;
    }

    const install = status?.canManage === true && status.enabled
        ? <Button nativeButton={false} render={<a href={paths.githubInstallApi()} />}>{status.installation === undefined ? "설치하기" : "저장소 고르기"}</Button>
        : undefined;

    return (
        <ScreenFrame title="깃허브" actions={install}>
            {notice === undefined ? null : <Alert variant={notice.tone === "error" ? "destructive" : "default"}><AlertDescription>{notice.text}</AlertDescription></Alert>}
            {error === null ? null : <ErrorText>{error}</ErrorText>}
            {status === null
                ? <ErrorText>불러오지 못했어요. 새로고침해 주세요.</ErrorText>
                : !status.enabled
                    ? <p className="text-muted-foreground">지금은 깃허브를 연결할 수 없어요. 운영자에게 알려 주세요.</p>
                    : status.installation === undefined
                        ? <p className="text-muted-foreground">{status.canManage ? "깃허브 앱을 설치하면 환경에서 저장소를 고를 수 있어요." : "조직 소유자가 깃허브 앱을 설치하면 환경에서 저장소를 고를 수 있어요."}</p>
                        : (
                            <Card className="flex flex-col gap-4 p-4">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2">
                                        <span className="font-medium">{status.installation.account}</span>
                                        <Badge variant="secondary">{status.installation.accountType === "Organization" ? "조직" : "개인"}</Badge>
                                    </div>
                                    {status.canManage
                                        ? (
                                            <AlertDialog>
                                                <AlertDialogTrigger render={<Button variant="outline" size="sm" />}>연결 끊기</AlertDialogTrigger>
                                                <AlertDialogContent>
                                                    <AlertDialogHeader>
                                                        <AlertDialogTitle>깃허브 연결을 끊을까요?</AlertDialogTitle>
                                                        <AlertDialogDescription>저장소를 고른 환경에서는 대화를 시작하지 못해요. 깃허브의 앱은 깃허브에서 따로 삭제해 주세요.</AlertDialogDescription>
                                                    </AlertDialogHeader>
                                                    <AlertDialogFooter>
                                                        <AlertDialogCancel>닫기</AlertDialogCancel>
                                                        <AlertDialogAction variant="destructive" onClick={() => void remove()}>연결 끊기</AlertDialogAction>
                                                    </AlertDialogFooter>
                                                </AlertDialogContent>
                                            </AlertDialog>
                                        )
                                        : null}
                                </div>
                                <RepositoryRows list={list} />
                            </Card>
                        )}
        </ScreenFrame>
    );
}

function RepositoryRows({ list }: { readonly list: RepositoryList | undefined })
{
    if (list === undefined)
    {
        return <PendingSection />;
    }

    if (list.kind !== "listed")
    {
        return <ErrorText>{list.kind === "uninstalled" ? "깃허브에서 앱이 삭제됐어요. 다시 설치해 주세요." : "저장소를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요."}</ErrorText>;
    }

    return list.repositories.length === 0
        ? <p className="text-muted-foreground">고른 저장소가 없어요.</p>
        : (
            <ul aria-label="저장소" className="flex flex-col divide-y divide-border">
                {list.repositories.map((repository) => (
                    <li key={repositoryKey(repository)} className="flex items-center gap-2 py-2">
                        <span className="font-mono">{repositoryKey(repository)}</span>
                        {repository.private ? <Badge variant="outline">비공개</Badge> : null}
                    </li>
                ))}
            </ul>
        );
}
