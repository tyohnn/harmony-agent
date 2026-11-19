"use client";

import { startTransition, useOptimistic } from "react";

import { appToolChoiceOf, builtinChoiceOf, choicesWithin, withAppDefault, withAppToolChoice, withBuiltinChoice, type DeploymentToolPermissions } from "@os-playground/agents";
import { orgLimitOf, orgLimitText } from "@os-playground/apps";
import { Card } from "@os-playground/ui/components/card";
import { toast } from "@os-playground/ui/components/toast";
import { Briefcase } from "@os-playground/ui/icons";

import { LogoTile } from "@/components/apps/LogoTile";
import { ErrorText } from "@/components/screen/ErrorText";
import type { DeploymentToolsView } from "@/lib/appCatalog";
import { appMenuValue } from "@/lib/deploymentTools";
import { logoSrc } from "@/lib/store";

import { setDeploymentToolsAction } from "../../../_lib/deploymentActions";
import { ChoiceButtons, ChoiceMenu } from "../../_components/ToolChoiceButtons";

/**
 * 배포된 에이전트 상세 › 도구 권한(2026-11-18, `docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md`).
 * 기본 제공 도구 카드(도구마다 네 단추)와, 에이전트 정의에 적힌 설치한 앱마다 카드 하나(앱 통째 메뉴와 도구마다 네 단추)다.
 *
 * ⚠ **조직의 상한을 넘는 값은 누를 수 없다**(도메인의 `choicesWithin`). 조직이 막은 도구는 끄기만, 늘 묻기로 정한 도구는 늘 허용을 고르지 못한다.
 *    앱 통째 메뉴는 조직이 그 앱에 하나라도 한계를 걸었으면 늘 허용을 고르지 못한다.
 * ⚠ 사람이 없는 턴(스케줄러 · 웹훅 · 앱 이벤트 · 에이전트가 전한 말 · 스레드 끝 알림 · 재실행)도 이 값으로 돌되, 늘 묻기는 허용으로 싣는다
 *    (2026-11-18, 2026-11-19 에 넓혔다, 도메인의 `unattendedTurn` · `deploymentToolGates`). 조직이 늘 묻기로 정한 도구도 그 턴에는 허용이고
 *    (`orgToolGates`), 끄기 · 막기는 그대로 막는다. 세션의 「항상 허용」은 그 자리에서 이 값을 넓히고, 끈 도구는 풀지 못한다.
 * ⚠ 누른 값은 곧바로 서고(`useOptimistic`) Server Action 이 통째로 저장한다. 저장하지 못하면 알리고 서버가 다시 그린 값으로 돌아간다.
 */
export function DeploymentToolsTab({ deploymentId, view }: { readonly deploymentId: string; readonly view: DeploymentToolsView | undefined })
{
    const [permissions, setPermissions] = useOptimistic<DeploymentToolPermissions>(view?.permissions ?? {});

    if (view === undefined)
    {
        return <div className="py-6"><ErrorText>도구 권한을 불러오지 못했어요. 새로고침해 주세요.</ErrorText></div>;
    }

    const readOnly = !view.editable;
    const save = (next: DeploymentToolPermissions): void => startTransition(async () =>
    {
        setPermissions(next);

        const saved = await setDeploymentToolsAction(deploymentId, next);

        if (!saved.ok)
        {
            toast.add({ title: "도구 권한을 바꾸지 못했어요", description: saved.error, type: "error" });
        }
    });

    return (
        <div className="flex flex-col gap-4 py-6">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                사람이 시작하지 않은 대화(스케줄러 · 웹훅 · 앱 이벤트 · 다른 에이전트가 전한 말)는 물을 사람이 없어 늘 묻기도 허용해요.
                {readOnly ? " 이 배포된 에이전트는 바꿀 수 없어요." : null}
            </p>

            <Card data-slot="builtin-tools" className="gap-0 py-0">
                <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                    <Briefcase className="size-5 text-muted-foreground" aria-hidden />
                    <span className="font-medium">기본 제공 도구</span>
                </div>
                <ul aria-label="기본 제공 도구" className="flex flex-col">
                    {view.builtin.map((tool) => (
                        <li key={tool.name} className="flex items-center gap-4 border-t border-border px-4 py-2 first:border-t-0">
                            <span className="w-24 font-mono text-[length:var(--ui-text-sm)]">{tool.name}</span>
                            <span className="flex-1 truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{tool.enabled ? tool.label : "에이전트 정의에서 껐어요"}</span>
                            <ChoiceButtons tool={tool.name} value={tool.enabled ? builtinChoiceOf(permissions, tool.name) : "off"} disabled={readOnly || !tool.enabled} onChange={(choice) => save(withBuiltinChoice(permissions, tool.name, choice))} />
                        </li>
                    ))}
                </ul>
            </Card>

            {view.apps.map((app) =>
            {
                const limit = orgLimitOf(app.policies);
                const limitText = orgLimitText(limit);
                const whole = limit.ask > 0 || limit.block > 0 ? choicesWithin("ask") : choicesWithin(undefined);

                return (
                    <Card key={app.appId} data-slot="app-tools" aria-label={app.name} className="gap-0 py-0">
                        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
                            <LogoTile name={app.name} src={logoSrc(app.logo)} />
                            <div className="flex min-w-0 flex-col">
                                <span className="font-medium">{app.name}</span>
                                {limitText === undefined ? null : <span data-slot="org-limit" className="text-[length:var(--ui-text-xs)] text-muted-foreground">{limitText}</span>}
                            </div>
                            <div className="ml-auto">
                                <ChoiceMenu label={`${app.name} 도구 권한`} value={appMenuValue(permissions, app.appId, app.tools.map((tool) => tool.name))} allowed={whole} disabled={readOnly} onChange={(choice) => save(withAppDefault(permissions, app.appId, choice))} />
                            </div>
                        </div>
                        {app.toolsRead
                            ? (
                                <ul aria-label={`${app.name} 도구`} className="flex flex-col">
                                    {app.tools.map((tool) => (
                                        <li key={tool.name} className="flex items-center gap-4 border-t border-border px-4 py-2 first:border-t-0">
                                            <span className="flex-1 truncate font-mono text-[length:var(--ui-text-sm)]">{tool.name}</span>
                                            <ChoiceButtons
                                                tool={tool.name}
                                                value={app.policies[tool.name] === "block" ? "off" : appToolChoiceOf(permissions, app.appId, tool.name)}
                                                allowed={choicesWithin(app.policies[tool.name])}
                                                disabled={readOnly}
                                                onChange={(choice) => save(withAppToolChoice(permissions, app.appId, tool.name, choice))}
                                            />
                                        </li>
                                    ))}
                                </ul>
                            )
                            : <p className="px-4 py-3 text-[length:var(--ui-text-sm)] text-muted-foreground">앱의 도구 목록을 읽지 못했어요. 앱 전체의 기본값만 정할 수 있어요.</p>}
                    </Card>
                );
            })}

            {view.missing.length === 0
                ? null
                : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">에이전트 정의에 적혔지만 조직에 설치하지 않은 앱: {view.missing.join(", ")}</p>}
        </div>
    );
}
