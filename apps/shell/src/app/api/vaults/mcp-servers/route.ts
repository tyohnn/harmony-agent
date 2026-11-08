import { connection } from "next/server";

import { storeConnectors } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * MCP 서버 고르기의 후보. 이 조직이 알고 있는 커넥터(운영 카탈로그와 부른 사람이 등록한 것)의 이름과 주소다. 직접 주소를 적는 길은 화면이 따로 둔다.
 * 주소에 변수 틀(`{이름}`)이 든 커넥터는 그대로 싣고, 화면이 채우게 한다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const rows = await storeConnectors(kernel);

    return Response.json(rows.map(({ connector }) => ({
        slug: connector.slug,
        name: connector.name,
        url: connector.url,
        ...(connector.description === undefined ? {} : { description: connector.description }),
        ...(connector.logo === undefined ? {} : { logo: connector.logo }),
    })));
});
