import { sharedWidgets } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 조직의 공유 목록(2026-11-10, 5단계). 같은 조직의 구성원 누구나 고친 때가 늦은 것부터 100줄까지 본다.
 *
 * ⚠ 줄의 원래 대화 번호(`sessionId`)는 호출한 사람이 그 세션을 볼 수 있을 때만 담긴다. 만든 사람이 조직에서 빠진 공유는 담지 않는다.
 */
export const GET = asPerson(async (_request, _context, kernel): Promise<Response> => Response.json({ shares: await sharedWidgets(kernel) }));
