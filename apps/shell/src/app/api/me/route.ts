import { connection } from "next/server";

import { gate, jarOf, kernelEnv } from "@os-playground/kernel";

import { NO_ACCESS, NO_SESSION } from "../_lib/kernel";

/**
 * 들어온 사람과 지금 조직, 속한 조직들. 조직 레일과 계정 메뉴가 그린다.
 *
 * ⚠ 세션이 없으면 401, 어느 조직의 구성원도 아니면 403 이고 몸의 `reason` 으로 화면이 `/login` · `/no-access` 로 보낸다.
 */
export async function GET(request: Request): Promise<Response>
{
    await connection();

    const admitted = await gate(jarOf(request.headers.get("cookie")), kernelEnv(), new Date());

    switch (admitted.kind)
    {
        case "no-session":
            return Response.json(NO_SESSION, { status: 401 });
        case "no-access":
            return Response.json(NO_ACCESS, { status: 403 });
        case "admitted":
            break;
    }

    const { principal, memberships, tenantId } = admitted;
    const current = memberships.find((membership) => membership.tenantId === tenantId);

    return Response.json({
        user: { id: principal.kind === "person" ? principal.userId : "", name: principal.kind === "person" ? principal.name : "" },
        current: { id: tenantId, name: current?.tenantName ?? "", role: current?.role ?? "member" },
        organizations: memberships.map((membership) => ({ id: membership.tenantId, name: membership.tenantName, role: membership.role })),
    });
}
