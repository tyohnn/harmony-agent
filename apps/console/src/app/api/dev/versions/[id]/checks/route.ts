import { connection } from "next/server";

import { myPublisher, versionChecks } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 제출하기 전의 검사(7c-3). 커넥터를 한 번 다시 스캔하고 검사마다의 결과를 준다. 그 버전을 업로드한 개발자만 호출한다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const version = await kernel.store.getVersion((await params).id);
    const [bundle, publisher] = await Promise.all([version === undefined ? undefined : kernel.store.getBundle(version.bundleId), myPublisher(kernel)]);

    if (version === undefined || bundle === undefined || publisher === undefined || bundle.publisherId !== publisher.id)
    {
        return Response.json({ error: "버전을 찾지 못했어요." }, { status: 404 });
    }

    return Response.json({ version: { ...version, skillFiles: {} }, checks: await versionChecks(version, kernel) });
});
