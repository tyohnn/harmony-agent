import { deleteDraftVersion } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 초안(아직 내지 않은 최신 버전)을 삭제한다(7c-3). 그 버전을 써 보기로 설치한 조직의 설치도 함께 제거한다. 남의 버전이면 404, 최신이 아니거나 낸 버전이면 409 다.
 */
type Params = { params: Promise<{ id: string }> };

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const deleted = await deleteDraftVersion((await params).id, kernel);

    return deleted.ok ? Response.json({ uninstalled: deleted.uninstalled }) : Response.json({ error: deleted.reason }, { status: deleted.status });
});
