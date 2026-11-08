import { connection } from "next/server";

import { decodeCredentialDraft } from "@os-playground/agents";
import { addCredential, getVault, listCredentials } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 금고의 자격 증명 목록과 넣기.
 *
 * ⚠ **값은 쓰기만 한다.** 본문의 `token` · `value` 는 받은 자리에서 봉인하고, 어느 답에도 싣지 않는다. 답의 줄에는 값이 있는지(`hasValue`)만 있다.
 * ⚠ 모양이 다르면 400, 검사에 걸리면 400 과 `issues`(칸 이름 `at` 과 까닭), 보관한 금고는 409, 금고의 열쇠가 없으면 503 이다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;

    return (await getVault(id, kernel)) === undefined ? Response.json({ error: "금고가 없어요." }, { status: 404 }) : Response.json(await listCredentials(id, kernel));
});

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const draft = decodeCredentialDraft(await request.json().catch(() => null));

    if (draft === undefined)
    {
        return Response.json({ error: "자격 증명을 넣지 못했어요. 종류와 칸을 다시 확인해 주세요." }, { status: 400 });
    }

    const written = await addCredential((await params).id, draft, kernel);

    switch (written.kind)
    {
        case "saved":
            return Response.json(written.credential, { status: 201 });
        case "invalid":
            return Response.json({ error: "고칠 곳이 있어요.", issues: written.issues }, { status: 400 });
        case "refused":
            return Response.json({ error: written.reason }, { status: written.status });
    }
});
