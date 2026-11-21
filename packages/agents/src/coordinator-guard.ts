import { coordinatedChannels, type ChannelScope } from "./channel";
import type { ProjectStaffing } from "./roster";

/**
 * 코디네이터를 지키는 막기(2026-11-06, 사람의 결정, `docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`
 * 「만들며 더 정한 것」). 코디네이터는 멘션 없는 말을 받고 스레드 끝을 모으므로, 맡은 이가 사라진 채널이 생기면 그 길이 멈춘다.
 *
 * - 프로젝트의 코디네이터인 고용한 에이전트는 보관하지 못한다(`archiveVerdict`). 코디네이터는 늘 하모니라 지금은 하모니가 아닌 고용한 에이전트가 맡은
 *   옛 프로젝트에서만 걸린다(서버가 뜰 때 하모니로 옮긴다, `ensureHarmony`).
 *
 * ⚠ 거절할 때는 「먼저 다른 에이전트로 코디네이터를 바꿔 주세요」라고 안내한다. 팀 코디네이터와 연 팀을 지키던 막기는 2026-11-20 에 팀과 함께 걷었다.
 */
export type ArchiveVerdict =
    | { readonly kind: "allowed" }
    /** 그 고용한 에이전트가 코디네이터를 맡은 채널 */
    | { readonly kind: "coordinating"; readonly channels: ReadonlyArray<ChannelScope> };

/** 그 고용한 에이전트를 보관해도 되는가. 코디네이터인 프로젝트가 하나라도 있으면 막는다 */
export const archiveVerdict = (instanceId: string, projects: ReadonlyArray<ProjectStaffing & { readonly id: string }>): ArchiveVerdict =>
{
    const channels = coordinatedChannels(instanceId, projects);

    return channels.length === 0 ? { kind: "allowed" } : { kind: "coordinating", channels };
};
