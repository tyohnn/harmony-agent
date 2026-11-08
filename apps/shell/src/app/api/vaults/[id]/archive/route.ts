import { archiveVault } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";
import { respond } from "../../_lib/respond";

/** 금고를 보관한다. 보관한 금고는 읽기만 하고 새 자격 증명을 받지 않는다. 다시 보관해도 처음 보관한 때를 둔다. */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> => respond(await archiveVault((await params).id, kernel)));
