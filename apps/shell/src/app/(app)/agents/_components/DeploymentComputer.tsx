"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { RefreshCw } from "@os-playground/ui/icons";

import type { DeploymentRow } from "@/lib/agentsApi";
import { computerLabel, networkLabel, packagesLabel, partsLabel } from "@/lib/environments";
import { computerView, listEnvironments, restartComputer, setDeploymentEnvironment, type ComputerView, type EnvironmentRow } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";

import { wallTime } from "./labels";

/**
 * 배포 카드의 컴퓨터 줄. 배포가 가리키는 환경(바꾸기), 컴퓨터가 어느 설정으로 언제 떴는지, 그 뒤 환경이 바뀌었으면 옛 설정이라는 알림과
 * 「새 설정으로 다시 띄우기」를 보인다.
 *
 * ⚠ 환경에는 버전이 없어서, 환경을 고치거나 배포가 다른 환경을 가리키게 되면 떠 있는 컴퓨터는 옛 설정이다. 다시 띄워야 지금 설정이 된다.
 * ⚠ 지금 컴퓨터는 로컬이라 설정을 적어 두기만 하고 지키지 않는다. 한 줄로 밝힌다.
 */
const NOT_BOOTED = "컴퓨터가 아직 없어요. 세션을 열면 떠요."; // ux-writing: 세션은 이 창의 메뉴 이름이다

export function DeploymentComputer({ deployment, onChange }: { readonly deployment: DeploymentRow; readonly onChange: () => void })
{
    const [view, setView] = useState<ComputerView | null | undefined>(null);
    const [choices, setChoices] = useState<ReadonlyArray<EnvironmentRow>>([]);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const archived = deployment.status === "archived";

    const load = useCallback(() => void computerView(deployment.id).then(setView), [deployment.id]);

    useEffect(() =>
    {
        load();
        void listEnvironments().then((rows) => setChoices(rows ?? []));
    }, [load, deployment.environmentId]);

    if (view === null || view === undefined)
    {
        return view === null ? null : <p className="text-[length:var(--ui-text-sm)] text-destructive">컴퓨터를 읽지 못했어요.</p>;
    }

    const { environment, computer } = view;
    const options = choices.filter((row) => row.archivedAt === undefined || row.id === environment.id);
    const stale = view.drift === "changed" || view.drift === "moved";

    const choose = (environmentId: string): void =>
    {
        setError(null);
        void setDeploymentEnvironment(deployment.id, environmentId).then((sent) =>
        {
            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            load();
            onChange();
        });
    };

    const restart = (): void =>
    {
        setBusy(true);
        setError(null);
        void restartComputer(deployment.id).then((sent) =>
        {
            setBusy(false);

            if (sent.ok)
            {
                setView(sent.value);
            }
            else
            {
                setError(sent.error);
            }
        });
    };

    return (
        <div role="group" aria-label="컴퓨터" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)]">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">환경</span>
                <Link href={paths.environment(environment.id)} className="font-medium hover:underline">{environment.name}</Link>
                {environment.archivedAt === undefined ? null : <Badge variant="outline">보관됨</Badge>}
                {archived || options.length < 2
                    ? null
                    : (
                        <NativeSelect aria-label="배포의 환경" size="sm" className="ml-auto" value={environment.id} onChange={(event) => choose(event.target.value)}>
                            {options.map((row) => <NativeSelectOption key={row.id} value={row.id}>{row.name}</NativeSelectOption>)}
                        </NativeSelect>
                    )}
            </div>
            {computer === undefined
                ? <p className="text-muted-foreground">{NOT_BOOTED}</p>
                : (
                    <>
                        <p>
                            <span className="text-muted-foreground">컴퓨터 · </span>
                            {computer.status === "running" ? "실행 중" : "멈춤"} · {wallTime(computer.bootedAt)}에 뜬 설정
                        </p>
                        <p aria-label="뜬 설정" className="text-muted-foreground">
                            {networkLabel(computer.spec.config)} · 패키지 {packagesLabel(computer.spec.config.packages)} · {computerLabel(computer.spec.computer)}
                        </p>
                        <p className="text-muted-foreground">로컬 컴퓨터라 이 설정을 적어 두기만 하고 지키지는 않아요.</p>
                    </>
                )}
            {stale
                ? (
                    <Alert>
                        <AlertTitle>{view.drift === "moved" ? "배포의 환경이 바뀌었어요" : "환경의 설정이 바뀌었어요"}</AlertTitle>
                        <AlertDescription>
                            {view.drift === "moved"
                                ? `이 컴퓨터는 ${view.bootedFrom ?? "전 환경"}의 설정으로 떠 있어요.`
                                : `이 컴퓨터는 바뀌기 전 설정으로 떠 있어요. 바뀐 곳: ${partsLabel(view.changed)}.`}
                        </AlertDescription>
                        {archived
                            ? null
                            : <AlertAction><Button size="sm" variant="outline" disabled={busy} onClick={restart}><RefreshCw data-icon="inline-start" aria-hidden />새 설정으로 다시 띄우기</Button></AlertAction>}
                    </Alert>
                )
                : null}
            {error === null ? null : <p role="alert" className="text-destructive">{error}</p>}
        </div>
    );
}
