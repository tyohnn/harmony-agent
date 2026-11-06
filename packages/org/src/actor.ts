import { Schema } from "effect";

/**
 * 조직의 사람과 판정받는 쪽. 팀 · 채널 · 드라이브의 판정이 모두 이 모양을 받는다.
 */

/**
 * 무엇을 할 수 있는지 판정받는 쪽. 조직의 사람이거나 조직이 고용한 에이전트(인스턴스, 화면의 「배포」)다.
 * 화면과 API 가 받은 값을 이 모양으로 읽으므로 Schema 로 둔다.
 */
export const Actor = Schema.Union([
    Schema.Struct({ type: Schema.Literal("user"), userId: Schema.String }),
    Schema.Struct({ type: Schema.Literal("instance"), instanceId: Schema.String }),
]);

export type Actor = typeof Actor.Type;

/** 조직의 사람(`org.member`). 소유자는 조직의 데이터를 책임지는 사람이다 */
export interface Member
{
    readonly tenantId: string;
    readonly userId: string;
    readonly role: "owner" | "member";
    readonly name?: string;
}

export const sameActor = (left: Actor, right: Actor): boolean =>
    left.type === "user" ? right.type === "user" && right.userId === left.userId : right.type === "instance" && right.instanceId === left.instanceId;
