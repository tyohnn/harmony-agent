import { connection } from "next/server";

import { isReviewer, myPublisher, personOf } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 들어온 사람. 콘솔의 계정 영역과 메뉴가 그린다. 개발자 프로필이 있는지와 심사자인지를 함께 준다(심사 메뉴는 심사자에게만 선다).
 *
 * ⚠ 콘솔은 조직을 선택하지 않는다. 개발자 프로필은 사람 하나의 것이다(7c). 다만 관문은 셸과 같아서 어느 조직의 구성원도 아니면 403 이다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const person = personOf(kernel);
    const publisher = await myPublisher(kernel);

    return Response.json({
        user: { id: person?.userId ?? "", name: person?.name ?? "" },
        publisher: publisher === undefined ? null : { id: publisher.id, displayName: publisher.displayName },
        reviewer: isReviewer(kernel),
    });
});
