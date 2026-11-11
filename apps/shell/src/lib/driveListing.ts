import type { Sent } from "./request";
import type { DriveEntry } from "./driveApi";

/**
 * 공간 하나의 파일 목록이 화면에 서는 모양. 읽지 못하는 공간(창구의 404)은 그 공간이 있는지 알리지 않고 「읽지 못함」으로만 선다.
 * 서버의 첫 읽기(드라이브 화면 · 채널의 「파일 및 링크」)가 창구의 답을 이 모양으로 옮겨 파일 칸에 넘긴다.
 */
export type DriveListing =
    | { readonly kind: "unreadable" }
    | { readonly kind: "failed"; readonly error: string }
    | { readonly kind: "ready"; readonly entries: ReadonlyArray<DriveEntry> };

export const listingOf = (sent: Sent<ReadonlyArray<DriveEntry>>): DriveListing =>
    sent.ok ? { kind: "ready", entries: sent.value } : sent.status === 404 ? { kind: "unreadable" } : { kind: "failed", error: sent.error };
