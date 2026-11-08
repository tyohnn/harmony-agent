import { deleteCredential } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";
import { respond } from "../../../_lib/respond";

/** 자격 증명을 지운다. 되돌릴 수 없다. 이 금고에 없는 번호는 404 다. */
type Params = { params: Promise<{ id: string; credentialId: string }> };

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const { id, credentialId } = await params;
    const outcome = await deleteCredential(id, credentialId, kernel);

    return outcome.ok ? Response.json({ deleted: true }) : respond(outcome);
});
