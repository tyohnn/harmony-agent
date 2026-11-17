import type { ChannelScope } from "./channel";
import { canWrite } from "./drive";
import type { Principal } from "./identity";
import type { Roster } from "./team";
import { channelVisibility } from "./visibility";

/**
 * 채널의 목적(2026-11-06, 사람의 결정). 팀 채널은 팀에, 프로젝트 채널은 프로젝트에 짧은 텍스트 하나로 적는다. 채널의 캔버스(`캔버스.md`)를 없애고
 * 그 역할을 이 칸이 맡는다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것: 캔버스를 걷고 목적 칸을 둔다」).
 *
 * ⚠ **목적은 짧다(200자).** 브리핑이 항상 담는 텍스트라 상한을 두고, 길게 적을 것은 채널 공간의 파일에 둔다.
 * ⚠ **칸이 없는 것과 빈 텍스트는 다르다.** 칸이 없으면 아직 적은 적이 없는 것이라 지난 캔버스에서 옮길 수 있고(`purposeFromCanvas`), 빈 텍스트는 사람이 비운 것이다.
 * ⚠ 고치는 사람은 그 채널 공간에 쓸 수 있는 사람이다(채널의 구성원 · 조직의 소유자). 캔버스를 고치던 사람과 같다.
 */

/** 목적의 상한(글자) */
export const PURPOSE_LIMIT = 200;

/** 없앤 캔버스가 있던 위치. 지난 채널의 목적을 처음 읽을 때 한 번 옮기는 데만 쓴다 */
export const LEGACY_CANVAS_PATH = "캔버스.md";

export type PurposeVerdict =
    | { readonly kind: "fits"; readonly purpose: string }
    | { readonly kind: "too_long"; readonly limit: number; readonly length: number };

/** 앞뒤 빈칸을 없애고 상한 안이면 받는다. 빈 텍스트는 비운 것으로 받는다 */
export const purposeVerdict = (text: string): PurposeVerdict =>
{
    const purpose = text.trim();
    const length = [...purpose].length;

    return length > PURPOSE_LIMIT ? { kind: "too_long", limit: PURPOSE_LIMIT, length } : { kind: "fits", purpose };
};

/** 그 채널의 목적을 고칠 수 있는가. 사람은 그 채널 공간에 쓸 수 있어야 하고, 시스템은 명부에 있는 채널을 고친다 */
export const canEditPurpose = (principal: Principal, channel: ChannelScope, roster: Roster): boolean =>
    principal.kind === "system" ? channelVisibility(roster, channel) !== undefined : canWrite(roster, { type: "user", userId: principal.userId }, channel);

/**
 * 지난 캔버스의 첫 단락을 목적으로 옮긴다. 빈 줄로 나뉜 첫 덩이에서 제목 기호(`#`)와 목록 기호(`-` · `*`)를 없애고 줄을 빈칸 하나로 잇는다.
 * 상한을 넘으면 상한에서 자르고 `…` 를 붙인다. 옮길 텍스트가 없으면 빈 텍스트다.
 */
export const purposeFromCanvas = (canvas: string): string =>
{
    const paragraph = canvas.split(/\n\s*\n/).map((block) => block.trim()).find((block) => block !== "") ?? "";
    const line = paragraph
        .split("\n")
        .map((each) => each.replace(/^\s*(#{1,6}|[-*])\s+/, "").trim())
        .filter((each) => each !== "")
        .join(" ")
        .replace(/\s+/g, " ");
    const chars = [...line];

    return chars.length > PURPOSE_LIMIT ? `${chars.slice(0, PURPOSE_LIMIT - 1).join("")}…` : line;
};
