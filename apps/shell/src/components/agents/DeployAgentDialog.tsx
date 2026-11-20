"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";

import type { AgentConfig } from "@os-playground/agents";

import { EnvironmentPicker } from "@/components/environments/EnvironmentPicker";
import { AgentPicker } from "./AgentPicker";
import { ErrorText } from "@/components/screen/ErrorText";
import { TEMPLATES } from "@/lib/agentTemplates";
import { createDeploymentAction } from "@/app/(app)/_lib/deploymentActions";
import { createAgentAction } from "@/app/(app)/_lib/agentActions";
import { listAgents, type AgentRow } from "@/lib/agentsApi";
import { listEnvironments, type EnvironmentRow } from "@/lib/environmentsApi";
import { choiceValue, deployChoices, deploymentName } from "@/lib/deployChoice";

/** 템플릿으로 조직의 에이전트를 만들고 그 번호를 돌려준다. 만들지 못하면 `undefined` 다 */
const madeAgent = async (config: AgentConfig): Promise<string | undefined> =>
{
    const created = await createAgentAction(config);

    return created.ok ? created.value.id : undefined;
};

/**
 * 「에이전트 고용하기」 대화 상자(2026-11-11). 고용한 에이전트는 따로 모아 보지 않고 쓰는 자리에서 만든다: 다이렉트 메시지의 「+」, 팀의 「팀원 추가」,
 * 프로젝트의 「초대하기」가 이 대화 상자를 열고, 만든 고용한 에이전트를 호출한 쪽이 받아 그 자리에 잇는다(`onDeployed`).
 *
 * ⚠ 선택지은 조직의 에이전트와 템플릿이다. 템플릿을 선택하면 먼저 조직의 에이전트로 만든 뒤 그 최신 버전을 고용한다.
 * ⚠ 일정 · 초기 메시지 · 예산은 여기서 묻지 않는다. 그런 고용한 에이전트는 에이전트 상세의 「에이전트 고용하기」에서 만든다.
 */
export function DeployAgentDialog({ open, onOpenChange, title, description, submitLabel, onDeployed }: {
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly title: string;
    readonly description?: string;
    readonly submitLabel: string;
    readonly onDeployed: (deployment: { readonly id: string; readonly name: string }) => void;
})
{
    const [agents, setAgents] = useState<ReadonlyArray<AgentRow> | null>(null);
    const [picked, setPicked] = useState("");
    const [typed, setTyped] = useState<string | undefined>(undefined);
    const [environmentId, setEnvironmentId] = useState("");
    const [busy, setBusy] = useState(false);
    // 템플릿으로 만든 에이전트. 고용한 에이전트가 실패해 다시 누르면 새로 만들지 않고 이것을 고용한다
    const [madeFrom, setMadeFrom] = useState<{ readonly template: string; readonly agentId: string } | undefined>(undefined);
    const [error, setError] = useState<string | null>(null);
    const [environments, setEnvironments] = useState<ReadonlyArray<EnvironmentRow> | null>(null);

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        setPicked("");
        setTyped(undefined);
        setMadeFrom(undefined);
        setEnvironmentId("");
        setError(null);
        // 대화 상자를 열 때 읽는다. 화면을 처음 그릴 값이 아니라 사람이 연 뒤에 쓰는 값이다(`.claude/rules/data-fetching.md`)
        void Promise.all([listAgents(), listEnvironments()]).then(([listed, rows]) =>
        {
            setAgents(listed);
            setEnvironments(rows ?? []);
        });
    }, [open]);

    const choices = deployChoices((agents ?? []).map((agent) => ({ id: agent.id, name: agent.config.name, ...(agent.archived === undefined ? {} : { archived: agent.archived }) })), TEMPLATES);
    const choice = choices.find((entry) => choiceValue(entry) === picked) ?? choices[0];
    const name = deploymentName(typed, choice);
    const chooseEnvironment = useCallback((next: string) => setEnvironmentId(next), []);

    const submit = async (): Promise<void> =>
    {
        if (choice === undefined || name.trim() === "")
        {
            setError("에이전트를 선택하고 이름을 적어 주세요.");

            return;
        }

        setBusy(true);
        setError(null);

        const template = choice.kind === "template" ? TEMPLATES.find((entry) => entry.key === choice.id) : undefined;
        const reused = template !== undefined && madeFrom?.template === template.key ? madeFrom.agentId : undefined;
        const agentId = template === undefined ? choice.id : reused ?? await madeAgent(template.config);

        if (template !== undefined && agentId !== undefined)
        {
            setMadeFrom({ template: template.key, agentId });
        }

        const created = agentId === undefined ? undefined : await createDeploymentAction(agentId, { name: name.trim(), ...(environmentId === "" ? {} : { environmentId }) });

        setBusy(false);

        if (created === undefined || !created.ok)
        {
            setError(created?.error ?? "고용하지 못했어요. 잠시 뒤 다시 눌러 주세요.");

            return;
        }

        onOpenChange(false);
        onDeployed({ id: created.value.id, name: name.trim() });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>{title}</DialogTitle>
                    {description === undefined ? null : <DialogDescription>{description}</DialogDescription>}
                </DialogHeader>
                <form
                    aria-label={title}
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        // 포털로 뜬 대화 상자의 제출이 바깥 양식으로 번지지 않게 막는다(`EnvironmentDialog` 와 같다)
                        event.preventDefault();
                        event.stopPropagation();
                        void submit();
                    }}
                >
                    <div className="flex flex-col gap-1.5">
                        <span className="font-medium">고용할 에이전트</span>
                        <AgentPicker label="고용할 에이전트" choices={choices} disabled={agents === null} value={choice === undefined ? "" : choiceValue(choice)} onValueChange={setPicked} />
                    </div>
                    <label className="flex flex-col gap-1.5">
                        <span className="font-medium">이름</span>
                        <Input aria-label="고용한 에이전트 이름" value={name} onChange={(event) => setTyped(event.target.value)} />
                    </label>
                    <div className="flex flex-col gap-1.5">
                        <span className="font-medium">환경</span>
                        <EnvironmentPicker environments={environments ?? []} disabled={environments === null} value={environmentId} onValueChange={chooseEnvironment} onArchived={(archived) => (archived.id === environmentId ? setEnvironmentId("") : undefined)} />
                    </div>
                    {error === null ? null : <ErrorText>{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={busy || agents === null}>{submitLabel}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
