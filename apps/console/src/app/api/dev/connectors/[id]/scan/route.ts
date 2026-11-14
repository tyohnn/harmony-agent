import { myPublisher, rescanConnector } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 커넥터를 다시 스캔한다(7c-1). 그 커넥터의 주인만 호출한다. 운영 카탈로그의 커넥터는 스토어의 상세에서 다시 스캔하지 않는다.
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const [publisher, connector] = await Promise.all([myPublisher(kernel), kernel.store.getConnector(id)]);

    if (connector === undefined || publisher === undefined || connector.owner.kind !== "publisher" || connector.owner.publisherId !== publisher.id)
    {
        return Response.json({ error: "커넥터를 찾지 못했어요." }, { status: 404 });
    }

    const scan = await rescanConnector(id, kernel);

    return scan === undefined ? Response.json({ error: "커넥터를 찾지 못했어요." }, { status: 404 }) : Response.json(scan);
});
