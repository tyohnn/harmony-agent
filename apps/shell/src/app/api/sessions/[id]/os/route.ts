import { connection } from "next/server";

import { answerSystemTools } from "@os-playground/kernel";

/**
 * 시스템 도구의 `os` 서버(실행 구조 C-2). 실행기의 클로드 코드가 MCP 로 붙는 창구다. 사람의 쿠키 없이 머리 `Authorization: Bearer <열쇠>` 로
 * 들어오고, 열쇠는 그 세션의 도는 차례 하나에만 듣는다.
 *
 * ⚠ **판정은 커널이 한다**(`packages/kernel/src/system-tools/mcp.ts`). 창구는 주소의 세션과 요청을 그대로 넘긴다.
 * ⚠ 이 주소는 커널의 `systemToolsUrl` 이 만들어 차례의 MCP 설정에 싣는다. 라우트를 옮기면 그 함수도 고친다.
 */
type Params = { params: Promise<{ id: string }> };

const answer = async (request: Request, { params }: Params): Promise<Response> =>
{
    await connection();

    return answerSystemTools((await params).id, request);
};

export const POST = answer;
export const GET = answer;
export const DELETE = answer;
