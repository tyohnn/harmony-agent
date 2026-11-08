import { archiveCredential } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";
import { respond } from "../../../../_lib/respond";

/** 자격 증명을 보관한다. 보관한 줄은 목록에 남지만 쓰지 못한다. */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string; credentialId: string }> }, kernel): Promise<Response> =>
{
    const { id, credentialId } = await params;

    return respond(await archiveCredential(id, credentialId, kernel));
});
