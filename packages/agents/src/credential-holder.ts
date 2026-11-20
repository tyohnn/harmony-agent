import { personHolder, type CredentialHolder } from "@os-playground/apps";

import type { Principal } from "./identity";
import type { Roster } from "./roster";

/**
 * 앱의 자격 증명의 주인(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`).
 *
 * ⚠ **연결(로그인)은 사람마다만이다.** 금고의 줄은 (조직, 사람, 앱 번호)마다 하나이고 주인은 늘 `person:<사람 번호>` 다. 턴은 그 턴의 실행 주체(`runnerOf`)의
 *    줄 하나를 싣는다. 2026-11-05 의 청중을 따르는 주인(조직 공개 · 비공개 채널)과 2026-11-06 의 고용한 에이전트의 에이전트 계정(`agent:`)은 걷었다. DB 에 남은 그
 *    주인의 줄은 새 코드가 읽지 않는다.
 */

/**
 * 그 사람이 그 주인의 줄을 맺거나 끊을 수 있는가. 제 줄만이고, 그 조직의 사람이어야 한다. 소유자도 남의 줄은 맺지 못한다.
 *
 * ⚠ 사람 없이 실행되는 길(시스템)은 아무 줄도 맺지 못한다. 연결은 사람의 동의다.
 */
export const canConnectHolder = (principal: Principal, holder: CredentialHolder, roster: Roster): boolean =>
    principal.kind === "person"
    && holder === personHolder(principal.userId)
    && roster.members.some((member) => member.userId === principal.userId);
