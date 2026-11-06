"use client";

import { useCallback, useState } from "react";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button, buttonVariants } from "@os-playground/ui/components/button";
import { ExternalLink } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";

import { returnPath } from "./connection";

/**
 * 「내 연결」의 앱 줄 아래 선 에이전트 계정(`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`). 조직 소유자에게만,
 * 에이전트를 받는 앱에만 선다. 배포마다 등록하기 · 권한 확인 · 등록 거두기가 있고, 권한은 앱의 화면에서 정한다.
 *
 * ⚠ 등록은 내 연결의 토큰으로 한다. 그 연결에 등록 권한이 없으면 「등록 권한 주기」가 다시 연결한다(커널이 소유자에게는 등록 범위를 함께 청한다).
 * ⚠ 앱이 준 권한은 마지막으로 받은 토큰의 범위다. 앱에서 바꿨으면 「권한 확인」을 눌러야 보인다.
 */
export const Accounts = Schema.Struct({
    manageUrl: Schema.optionalKey(Schema.String),
    ready: Schema.Boolean,
    agents: Schema.Array(Schema.Struct({
        deploymentId: Schema.String,
        name: Schema.String,
        state: Schema.Literals(["registered", "not-registered", "needs-reregister"]),
        scope: Schema.optionalKey(Schema.String),
    })),
});

const Done = Schema.Struct({ ok: Schema.Boolean });

const Checked = Schema.Struct({ scope: Schema.String });

const Started = Schema.Struct({ authorizationUrl: Schema.String });

/** 등록한 에이전트와 다시 등록해야 하는 에이전트를 위에 세운다 */
const ORDER = { registered: 0, "needs-reregister": 1, "not-registered": 2 } as const;

const STATE = {
    registered: { label: "등록함", variant: "secondary" },
    "not-registered": { label: "등록 안 함", variant: "outline" },
    "needs-reregister": { label: "다시 등록해야 해요", variant: "destructive" },
} as const;

/** 앱이 준 범위를 사람에게 보일 글 */
const scopeText = (scope: string | undefined): string | undefined =>
    scope === undefined ? undefined : scope.trim() === "" ? "앱에서 아직 권한을 받지 않았어요" : `앱이 준 권한: ${scope}`;

export function AgentAccounts({ appId, appName, initial }: {
    readonly appId: string;
    readonly appName: string;
    readonly initial: typeof Accounts.Type;
})
{
    const [accounts, setAccounts] = useState(initial);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const reload = useCallback(async (): Promise<void> =>
    {
        const next = await read(Accounts, paths.appAgentsApi(appId));

        if (next !== undefined)
        {
            setAccounts(next);
        }
    }, [appId]);

    const run = (deploymentId: string, work: () => Promise<string | undefined>): void =>
    {
        setBusy(deploymentId);
        setError(null);
        setNotice(null);
        void work().then(async (failed) =>
        {
            setBusy(null);

            if (failed !== undefined)
            {
                setError(failed);
            }

            await reload();
        });
    };

    const register = (deploymentId: string): void => run(deploymentId, async () =>
    {
        const sent = await send(Done, paths.appAgentsApi(appId), json("POST", { deploymentId }));

        if (sent.ok)
        {
            setNotice("등록했어요. 앱에서 이 에이전트의 권한을 정해 주세요.");
        }

        return sent.ok ? undefined : sent.error;
    });

    const check = (deploymentId: string, name: string): void => run(deploymentId, async () =>
    {
        const sent = await send(Checked, paths.appAgentsApi(appId), json("POST", { deploymentId, action: "check" }));

        if (sent.ok)
        {
            setNotice(`${name}: ${scopeText(sent.value.scope) ?? ""}`);
        }

        return sent.ok ? undefined : sent.error;
    });

    const unregister = (deploymentId: string): void => run(deploymentId, async () =>
    {
        const sent = await send(Done, paths.appAgentsApi(appId, deploymentId), { method: "DELETE" });

        return sent.ok ? undefined : sent.error;
    });

    // 등록 권한을 받으려고 내 연결을 다시 맺는다. 커널이 조직 소유자에게는 등록 범위를 함께 청한다
    const grant = (): void =>
    {
        setBusy("grant");
        void send(Started, paths.appConnectionApi(appId), json("POST", { holder: "me", returnTo: returnPath(window.location.pathname, window.location.search) })).then((started) =>
        {
            if (started.ok)
            {
                window.location.assign(started.value.authorizationUrl);

                return;
            }

            setBusy(null);
            setError(started.error);
        });
    };

    return (
        <section data-slot="agent-accounts" aria-label={`${appName}의 에이전트`} className="flex flex-col gap-2 border-t pt-3">
            <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[length:var(--ui-text-sm)] font-medium">에이전트</h3>
                <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">등록한 에이전트는 채널에서 사람 없이 이 앱을 써요. 권한은 앱에서 정해요.</p>
                {accounts.manageUrl === undefined
                    ? null
                    : <a className={buttonVariants({ variant: "ghost", size: "sm", className: "ml-auto" })} href={accounts.manageUrl} target="_blank" rel="noreferrer">앱에서 권한 정하기<ExternalLink data-icon="inline-end" aria-hidden /></a>}
            </div>
            {accounts.ready
                ? null
                : (
                    <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">에이전트를 등록하려면 내 연결에 등록 권한이 있어야 해요.</p>
                        <Button size="sm" variant="outline" disabled={busy !== null} onClick={grant}>등록 권한 주기</Button>
                    </div>
                )}
            {accounts.agents.length === 0
                ? <p className="text-[length:var(--ui-text-xs)] text-muted-foreground">등록할 에이전트가 없어요. 먼저 에이전트를 배포해 주세요.</p>
                : (
                    <ul aria-label="에이전트 계정" className="flex flex-col gap-1">
                        {[...accounts.agents].sort((a, b) => ORDER[a.state] - ORDER[b.state]).map((agent) =>
                        {
                            const state = STATE[agent.state];
                            const scope = agent.state === "registered" ? scopeText(agent.scope) : undefined;

                            return (
                                <li key={agent.deploymentId} data-deployment={agent.deploymentId} className="flex flex-wrap items-center gap-2">
                                    <span className="text-[length:var(--ui-text-sm)]">{agent.name}</span>
                                    <Badge variant={state.variant}>{state.label}</Badge>
                                    {scope === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{scope}</span>}
                                    <span className="ml-auto flex items-center gap-1">
                                        {agent.state === "registered"
                                            ? (
                                                <>
                                                    <Button size="sm" variant="ghost" disabled={busy !== null} aria-label={`${agent.name} 권한 확인`} onClick={() => check(agent.deploymentId, agent.name)}>권한 확인</Button>
                                                    <Button size="sm" variant="ghost" disabled={busy !== null} aria-label={`${agent.name} 등록 거두기`} onClick={() => unregister(agent.deploymentId)}>등록 거두기</Button>
                                                </>
                                            )
                                            : (
                                                <Button size="sm" variant="outline" disabled={busy !== null || !accounts.ready} aria-label={`${agent.name} ${agent.state === "needs-reregister" ? "다시 등록하기" : "등록하기"}`} onClick={() => register(agent.deploymentId)}>
                                                    {agent.state === "needs-reregister" ? "다시 등록하기" : "등록하기"}
                                                </Button>
                                            )}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            {notice === null ? null : <p role="status" className="text-[length:var(--ui-text-xs)] text-muted-foreground">{notice}</p>}
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-xs)] text-destructive">{error}</p>}
        </section>
    );
}
