import type { Member } from "./team";

/**
 * 부르는 쪽(12단계). 커널의 연산은 모두 「어느 조직에서, 누가」 부르는지를 받는다. 조직은 커널 설정의 `tenantId` 가 들고, 누구인지는
 * 이 모양이 들고 다닌다.
 *
 * ⚠ **사람은 관문이 세운다.** 창의 요청마다 세션 → 조직 소속 → 행의 차례로 확정한 사람이고, 역할은 그 조직의 `member` 줄이 정한다.
 * ⚠ **시스템은 사람 없이 도는 길이다.** 일정 · 채널의 하루 · 들어오는 웹훅 · 앱 이벤트 · 앱의 열쇠처럼 사람의 쿠키 없이 들어오는 길은
 *    장부의 줄(배포 · 구독)이나 서명한 열쇠에서 조직을 읽고, 어느 길로 들어왔는지(`via`)만 적는다.
 */
export type SystemPath = "schedule" | "channel-day" | "hook" | "app-event" | "app-key" | "download" | "oauth-metadata";

export type Principal =
    | { readonly kind: "person"; readonly userId: string; readonly role: Member["role"]; readonly name: string }
    | { readonly kind: "system"; readonly via: SystemPath };

export const systemPrincipal = (via: SystemPath): Principal => ({ kind: "system", via });
