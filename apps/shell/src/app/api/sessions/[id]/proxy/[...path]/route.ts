import { connection } from "next/server";

import { answerProxy } from "@os-playground/kernel";

/**
 * 실행기 밖의 대리 창구(실행 구조 C-5). 실행기의 클로드 코드가 모델 호출(`/model/v1/messages`)과 앱 서버의 MCP(`/apps/<이름>`)를 여기로 보낸다.
 * 사람의 쿠키 없이 머리 `Authorization: Bearer <열쇠>` 로 들어오고, 열쇠는 그 세션의 도는 차례 하나에만 듣는다.
 *
 * ⚠ **비밀은 서버가 붙인다**(`packages/kernel/src/turn-proxy.ts`). 창구는 주소의 세션 · 길 조각 · 요청을 그대로 넘기고, 답(스트림 포함)을 그대로 돌려준다.
 * ⚠ 이 주소는 커널의 `proxyUrl` 이 만들어 차례의 환경과 MCP 설정에 싣는다. 라우트를 옮기면 그 함수도 고친다.
 */
type Params = { params: Promise<{ id: string; path: ReadonlyArray<string> }> };

const answer = async (request: Request, { params }: Params): Promise<Response> =>
{
    await connection();

    const { id, path } = await params;

    return answerProxy(id, path, request);
};

export const POST = answer;
export const GET = answer;
export const DELETE = answer;
