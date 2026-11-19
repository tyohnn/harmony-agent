import { connection } from "next/server";
import { Option, Schema } from "effect";

import { DeploymentToolPermissions } from "@os-playground/agents";
import { deploymentToolsView, setDeploymentToolPermissions } from "@os-playground/kernel";

import { MANAGED_DEPLOYMENT } from "@/lib/deployments";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포된 에이전트의 도구 권한(2026-11-18). `GET` 은 「도구 권한」 탭이 그릴 것(기본 제공 도구 여섯 · 에이전트 정의의 앱마다 도구와 조직의 정책 · 지금 값 · 고칠 수 있는지),
 * `PUT { permissions }` 는 도구 권한을 통째로 바꾸고 바뀐 탭의 값을 돌려준다.
 *
 * ⚠ 볼 수 없는 배포된 에이전트(다른 조직의 것)는 404 다. 하모니는 읽기도 바꾸기도 409(하모니는 도구 권한을 갖지 않는다, 2026-11-19),
 *    보관한 배포된 에이전트를 바꾸면 409, 모양이나 상한이 틀리면 400 이다.
 * ⚠ 누가 바꾸는가는 배포된 에이전트의 환경 바꾸기와 같다(그 조직의 사람, 커널의 `setDeploymentToolPermissions`).
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ permissions: DeploymentToolPermissions });

const MISSING = { error: "배포된 에이전트가 없어요." } as const;

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const view = await deploymentToolsView((await params).id, kernel);

    if (view === "managed")
    {
        return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
    }

    return view === undefined ? Response.json(MISSING, { status: 404 }) : Response.json(view);
});

export const PUT = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "도구 권한의 형식이 맞지 않아요." }, { status: 400 });
    }

    const { id } = await params;
    const updated = await setDeploymentToolPermissions(id, body.value.permissions, kernel);

    switch (updated)
    {
        case undefined:
            return Response.json(MISSING, { status: 404 });
        case "archived":
            return Response.json({ error: "보관한 배포된 에이전트는 바꿀 수 없어요." }, { status: 409 });
        case "managed":
            return Response.json({ error: MANAGED_DEPLOYMENT }, { status: 409 });
        case "invalid":
            return Response.json({ error: "도구 이름이 너무 길거나 정한 것이 너무 많아요." }, { status: 400 });
        default:
        {
            const view = await deploymentToolsView(id, kernel);

            return view === undefined || view === "managed" ? Response.json(MISSING, { status: 404 }) : Response.json(view);
        }
    }
});
