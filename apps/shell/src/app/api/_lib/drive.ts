import { personOf, type DriveCaller, type KernelConfig, type SpaceScope } from "@os-playground/kernel";

import { parseSpace } from "@/lib/drive";

/**
 * 드라이브 창구들이 함께 쓰는 것. 주소의 `?space=` 를 공간으로 읽고, 호출한 이를 관문이 들인 사람으로 정한다.
 *
 * ⚠ **창이 호출하는 드라이브는 늘 관문이 들인 사람의 자격이다.** 판정은 커널의 드라이브 API 가 하고, 여기서는 누가 호출했는지만 넘긴다.
 *    세션은 커널 안에서 그 고용한 에이전트의 자격으로 호출하므로 이 창구를 지나지 않는다.
 */
export const callerOf = (kernel: KernelConfig): DriveCaller => ({ type: "user_actor", userId: personOf(kernel)?.userId ?? "" });

export const spaceOf = (request: Request): SpaceScope | undefined => parseSpace(new URL(request.url).searchParams.get("space"));

export const pathOf = (request: Request): string | null => new URL(request.url).searchParams.get("path");

/** `?version=` 의 버전 번호. 없거나 1 보다 작은 정수가 아니면 지금 버전이다 */
export const versionOf = (request: Request): number | undefined =>
{
    const value = Number(new URL(request.url).searchParams.get("version") ?? "");

    return Number.isInteger(value) && value >= 1 ? value : undefined;
};

export const NO_SPACE = (): Response => Response.json({ error: "공간을 선택해 주세요." }, { status: 400 });

export const NO_PATH = (): Response => Response.json({ error: "파일을 선택해 주세요." }, { status: 400 });

/** 읽지 못하는 공간은 없는 것으로 답한다. 공간이 있는지조차 알리지 않는다 */
export const UNREADABLE = (): Response => Response.json({ error: "이 공간을 찾지 못했어요." }, { status: 404 });

/** 파일이 있는 드라이브에 닿지 못해 쓰지 못했다. 쓴 것이 없으니 다시 저장하면 된다 */
export const UNAVAILABLE = (): Response => Response.json({ error: "드라이브에 연결하지 못해 저장하지 못했어요. 잠시 뒤 다시 저장해 주세요." }, { status: 503 });
