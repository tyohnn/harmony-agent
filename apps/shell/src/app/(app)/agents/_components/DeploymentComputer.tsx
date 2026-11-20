"use client";

import { useState, useTransition } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { RefreshCw } from "@os-playground/ui/icons";

import type { DeploymentRow } from "@/lib/agentsApi";
import { computerLabel, networkLabel, packagesLabel, partsLabel } from "@/lib/environments";
import type { ComputerView, EnvironmentRow } from "@/lib/environmentsApi";
import { EnvironmentPicker } from "@/components/environments/EnvironmentPicker";
import { ErrorText } from "@/components/screen/ErrorText";

import { restartComputerAction, setDeploymentEnvironmentAction } from "../../_lib/deploymentActions";
import { wallTime } from "./labels";

/**
 * 고용한 에이전트 카드의 컴퓨터 줄. 고용한 에이전트가 가리키는 환경(선택기로 바꾸고 「편집」으로 고친다, 2026-11-11), 컴퓨터가 어느 설정으로 언제 떴는지, 그 뒤 환경이 바뀌었으면 옛 설정이라는 알림과
 * 「새 설정으로 재시작」를 보인다.
 *
 * ⚠ 환경에는 버전이 없어서, 환경을 고치거나 고용한 에이전트가 다른 환경을 가리키게 되면 떠 있는 컴퓨터는 옛 설정이다. 다시 띄워야 지금 설정이 된다.
 * ⚠ 지금 컴퓨터는 로컬이라 설정을 적어 두기만 하고 지키지 않는다. 그 사실은 환경 양식 맨 위 한 곳에서만 알리고 여기서는 되풀이하지 않는다.
 * ⚠ 다른 사람의 환경이면(`kind: "others"`, 2026-11-19) 창구가 이름과 옛 설정인지만 준다. 선택기 · 뜬 설정 · 바뀐 곳을 세우지 않고 「다른 사람의 환경」이라고만 적는다.
 *    선택기는 값이 내 목록에 없으면 기본 환경을 골라 고용한 에이전트의 환경을 바꾸려 하므로 세우지 않는다. 다시 띄우기도 환경의 주인만 하므로(창구 403) 「새 설정으로 재시작」을 세우지 않는다.
 * ⚠ 남의 환경으로 뜬 컴퓨터를 내 환경으로 옮긴 뒤에는 창구가 뜬 설정을 싣지 않아(`computer.spec` 이 없다) 「실행된 설정」 줄을 세우지 않는다.
 */
const NOT_BOOTED = "컴퓨터가 아직 없어요. 세션을 열면 떠요."; // ux-writing: 세션은 이 창의 메뉴 이름이다

export function DeploymentComputer({ deployment, view, environments, onChange }: {
    readonly deployment: DeploymentRow;
    /** 고용한 에이전트의 컴퓨터. 서버가 읽어 넘긴다(`agents/_lib/loadAgents.ts` 의 `loadComputerView`). 읽지 못하면 `undefined` 다 */
    readonly view: ComputerView | undefined;
    readonly environments: ReadonlyArray<EnvironmentRow>;
    /** 대화 상자에서 환경을 고치거나 보관한 뒤 서버가 다시 그리게 한다(`router.refresh()`). 환경 바꾸기 · 재시작는 액션이 다시 그린다 */
    readonly onChange: () => void;
})
{
    const [error, setError] = useState<string | null>(null);
    const [busy, startTransition] = useTransition();
    const archived = deployment.status === "archived";

    if (view === undefined)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-destructive">컴퓨터를 읽지 못했어요. 다시 열어 주세요.</p>;
    }

    const stale = view.drift === "changed" || view.drift === "moved";

    const restart = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await restartComputerAction(deployment.id);

            setError(sent.ok ? null : sent.error);
        });
    };

    const restartAction = archived
        ? null
        : <AlertAction><Button size="sm" variant="outline" disabled={busy} onClick={restart}><RefreshCw data-icon="inline-start" aria-hidden />새 설정으로 재시작</Button></AlertAction>;

    if (view.kind === "others")
    {
        return (
            <div role="group" aria-label="컴퓨터" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)]">
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">환경</span>
                    <span>{view.environment.name}</span>
                    <Badge variant="outline">다른 사람의 환경</Badge>
                </div>
                <p className="text-muted-foreground">설정과 컴퓨터는 환경을 만든 사람만 볼 수 있어요.</p>
                {stale
                    ? (
                        <Alert>
                            <AlertTitle>환경의 설정이 바뀌었어요</AlertTitle>
                            <AlertDescription>이 컴퓨터는 바뀌기 전 설정으로 떠 있어요. 환경을 만든 사람이 다시 띄울 수 있어요.</AlertDescription>
                        </Alert>
                    )
                    : null}
                {error === null ? null : <ErrorText>{error}</ErrorText>}
            </div>
        );
    }

    const { environment, computer } = view;

    const choose = (environmentId: string): void =>
    {
        if (environmentId === environment.id)
        {
            // 편집에서 저장하면 같은 환경을 다시 선택한다. 설정이 바뀌었을 수 있어 서버가 다시 그린다
            onChange();

            return;
        }

        setError(null);
        // 액션이 끝나면 서버가 다시 그린다(`refresh()`). 화면은 실패한 이유만 든다
        startTransition(async () =>
        {
            const sent = await setDeploymentEnvironmentAction(deployment.id, environmentId);

            setError(sent.ok ? null : sent.error);
        });
    };

    return (
        <div role="group" aria-label="컴퓨터" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)]">
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">환경</span>
                <EnvironmentPicker environments={environments} label="고용한 에이전트의 환경" value={environment.id} disabled={archived || busy} onValueChange={choose} onArchived={onChange} />
                {environment.archivedAt === undefined ? null : <Badge variant="outline">보관됨</Badge>}
            </div>
            {computer === undefined
                ? <p className="text-muted-foreground">{NOT_BOOTED}</p>
                : (
                    <>
                        <p>
                            <span className="text-muted-foreground">컴퓨터 · </span>
                            {computer.status === "running" ? "실행 중" : "멈춤"} · {wallTime(computer.bootedAt)}에 띄운 설정
                        </p>
                        {computer.spec === undefined
                            ? null
                            : (
                                <p aria-label="실행된 설정" className="text-muted-foreground">
                                    {networkLabel(computer.spec.config)} · 패키지 {packagesLabel(computer.spec.config.packages)} · {computerLabel(computer.spec.computer)}
                                </p>
                            )}
                    </>
                )}
            {stale
                ? (
                    <Alert>
                        <AlertTitle>{view.drift === "moved" ? "고용한 에이전트의 환경이 바뀌었어요" : "환경의 설정이 바뀌었어요"}</AlertTitle>
                        <AlertDescription>
                            {view.drift === "moved"
                                ? `이 컴퓨터는 ${view.bootedFrom ?? "이전 환경"}의 설정으로 떠 있어요.`
                                : `이 컴퓨터는 바뀌기 전 설정으로 떠 있어요. 바뀐 곳: ${partsLabel(view.changed)}.`}
                        </AlertDescription>
                        {restartAction}
                    </Alert>
                )
                : null}
            {error === null ? null : <ErrorText>{error}</ErrorText>}
        </div>
    );
}
