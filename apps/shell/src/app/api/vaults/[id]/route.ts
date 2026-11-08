import { connection } from "next/server";

import { deleteVault, getVault, listCredentials, renameVault } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";
import { nameOf, respond } from "../_lib/respond";

/**
 * 금고 하나. 읽기(자격 증명과 함께, 값 없이) · 이름 바꾸기 · 지우기.
 *
 * ⚠ 보관한 금고는 이름을 바꾸지 못해 409 다. 지우기는 만든 사람과 조직의 소유자만 해서 아니면 403 이고, 안의 자격 증명도 함께 지운다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const summary = await getVault(id, kernel);

    return summary === undefined ? Response.json({ error: "금고가 없어요." }, { status: 404 }) : Response.json({ ...summary, credentialList: await listCredentials(id, kernel) });
});

export const PATCH = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const name = await nameOf(request);

    return name === undefined ? Response.json({ error: "금고 이름을 적어 주세요." }, { status: 400 }) : respond(await renameVault((await params).id, name, kernel));
});

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const outcome = await deleteVault((await params).id, kernel);

    return outcome.ok ? Response.json({ deleted: true }) : respond(outcome);
});
