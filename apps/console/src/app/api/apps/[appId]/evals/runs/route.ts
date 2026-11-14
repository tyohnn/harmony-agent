import { Option, Schema } from "effect";

import { evalRunnerFor, runEval } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 평가 세트를 버전 하나에 실행한다(7d-4). 실행기는 서버가 선택한다(실물 모드면 Agent SDK, `KERNEL_EVAL_RUNNER=scripted` 면 시험 실행기).
 * 선택할 실행기가 없으면 409, 케이스가 없으면 400, 내 버전이 아니면 404 다. 케이스를 모두 실행한 뒤에 답한다.
 */
type Params = { params: Promise<{ appId: string }> };

const Body = Schema.Struct({ versionId: Schema.String });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "실행할 버전을 선택해 주세요." }, { status: 400 });
    }

    const started = await runEval((await params).appId, body.value.versionId, evalRunnerFor(kernel), kernel);

    return started.ok ? Response.json(started.run, { status: 201 }) : Response.json({ error: started.reason }, { status: started.status });
});
