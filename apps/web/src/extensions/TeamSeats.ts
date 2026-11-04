import { Context, Effect, Layer } from "effect";

/**
 * 확장 지점: 조직에 사람이 들어왔다. 코어(팀 초대 · 첫 로그인)가 알리고 모듈(결제)이 그 주기에 늘어난 자리를 셈한다.
 *
 * ⚠ **코어는 이 포트만 안다.** 요금제 · 구독 · 토스를 모른다. 결제 모듈이 없으면 기본 구현(`unchangedTeamSeats`)이 서서
 *    아무것도 하지 않는다. 어느 구현을 잇는지는 `lib/modules.ts` 하나가 정한다.
 * ⚠ **알리는 일은 실패하지 않는다.** 들어온 사람은 이미 들어왔다. 셈하지 못한 자리는 모듈이 기록에 남기고, 다음에 사람이
 *    들어올 때 다시 셈한다(들어온 사람 수로 셈하므로 빠진 자리도 그때 함께 잡힌다).
 */
export class TeamSeats extends Context.Service<TeamSeats, {
    readonly joined: (tenantId: string) => Effect.Effect<void>;
}>()("@os-playground/web/extensions/TeamSeats")
{}

/** 모듈이 없을 때. 자리를 셈하지 않는다 */
export const unchangedTeamSeats: Layer.Layer<TeamSeats> =
    Layer.succeed(TeamSeats, TeamSeats.of({ joined: () => Effect.void }));
