import { connection } from "next/server";
import { Option, Schema } from "effect";

import { agentAccounts, checkAgentAccount, getApp, registerAgent, unregisterAgent, type AgentRegisterFailure } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포된 에이전트의 에이전트 계정(`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`). 조직 소유자가 「내 연결」에서 배포된 에이전트를 앱에
 * 등록하고(`POST`), 앱에서 바꾼 권한을 확인하고(`POST` 의 `check`), 등록을 거둔다(`DELETE ?deployment=`). `GET` 은 배포된 에이전트마다의 등록 상태다.
 *
 * ⚠ 답에는 토큰도 관리 토큰도 없다. 상태와 앱이 준 범위뿐이다.
 * ⚠ 조직 소유자가 아니거나 에이전트를 받지 않는 앱이면 `GET` 은 404 다. 누가 등록하는지는 커널이 판정한다(403).
 * ⚠ 하모니는 목록에 서지 않고, 등록하려 하면 다른 바꾸기 창구처럼 409 다(2026-11-19, 커널의 `managed`). 규칙 전에 선 하모니의 등록은 서버가 뜰 때 커널이 거둔다(`forgetManagedAgentAccounts`).
 */
type Params = { params: Promise<{ id: string }> };

const ERROR: Readonly<Record<AgentRegisterFailure, readonly [number, string]>> = {
    "missing-app": [404, "설치한 앱이 아니에요."],
    unsupported: [409, "이 앱은 에이전트를 받지 않아요."],
    forbidden: [403, "조직 소유자만 에이전트를 등록해요."],
    "missing-deployment": [404, "에이전트를 찾을 수 없어요."],
    managed: [409, MANAGED_DEPLOYMENT],
    "not-connected": [409, "먼저 이 앱을 연결해 주세요."],
    scope: [409, "에이전트를 등록할 권한이 없어요. 「등록 권한 주기」로 다시 연결해 주세요."],
    vault: [503, "연결 정보를 저장할 수 없어요. 관리자에게 알려 주세요."],
    keys: [503, "서명 키가 없어 등록하지 못했어요. 관리자에게 알려 주세요."],
    discovery: [502, "앱에 연결할 수 없어요. 잠시 뒤 다시 해 주세요."],
    "no-registration": [409, "이 앱은 에이전트를 받지 않아요."],
    registration: [502, "앱이 등록을 받지 않았어요. 앱을 만든 곳에 알려 주세요."],
};

const CHECK_ERROR = {
    forbidden: [403, "조직 소유자만 권한을 확인해요."],
    "missing-app": [404, "설치한 앱이 아니에요."],
    absent: [404, "등록하지 않은 에이전트예요."],
    reconnect: [409, "앱이 이 에이전트를 받지 않아요. 다시 등록해 주세요."],
    unavailable: [502, "앱에 연결할 수 없어요. 잠시 뒤 다시 해 주세요."],
} as const;

const Body = Schema.Struct({ deploymentId: Schema.String, action: Schema.optionalKey(Schema.Literals(["register", "check"])) });

const fail = ([status, error]: readonly [number, string]): Response => Response.json({ error }, { status });

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const app = await getApp((await params).id, kernel);
    const accounts = app === undefined ? undefined : await agentAccounts(app, kernel);

    return accounts === undefined ? fail([404, "볼 수 있는 에이전트 계정이 없어요."]) : Response.json(accounts);
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const appId = (await params).id;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return fail([400, "어느 에이전트인지 알려 주세요."]);
    }

    if (body.value.action === "check")
    {
        const checked = await checkAgentAccount(appId, body.value.deploymentId, kernel);

        return checked.ok ? Response.json({ scope: checked.scope }) : fail(CHECK_ERROR[checked.reason]);
    }

    const registered = await registerAgent(appId, body.value.deploymentId, kernel);

    return registered.ok ? Response.json({ ok: true }) : fail(ERROR[registered.reason]);
});

export const DELETE = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const result = await unregisterAgent((await params).id, new URL(request.url).searchParams.get("deployment") ?? "", kernel);

    return result === "removed" ? Response.json({ ok: true }) : result === "forbidden" ? fail([403, "조직 소유자만 등록을 거둬요."]) : fail([404, "등록하지 않은 에이전트예요."]);
});
