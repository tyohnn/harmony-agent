import type { SessionEvent } from "@os-playground/session";

import { hasPermission, type AppManifest } from "./manifest";
import { appToolOf } from "./tools";

/**
 * 앱이 읽는 대화. 읽기 API(`GET /api/apps/<앱>/sessions/<세션>/messages`)가 DB 의 이벤트를 이 모양으로 옮겨 돌려준다.
 *
 * ⚠ **앱이 개선에 쓸 자료는 DB 에 쌓인 대화다.** 모델이 사용자 메시지를 도구 인자로 옮겨 주지 않아도, 앱은 제 도구가 호출된 턴의
 *    말과 답을 여기서 읽는다.
 * ⚠ **범위는 권한이 정한다.** `conversation.read` 가 없으면 그 앱의 도구 호출과 답만, 있으면 그 앱의 도구가 호출된 턴 전체에서
 *    사용자 메시지 · 완성된 답 · 그 앱의 도구 호출을 돌려준다. 그 앱의 도구가 호출되지 않은 턴은 어느 쪽이든 돌려주지 않는다.
 * ⚠ 다른 도구의 호출(Bash · Read · 다른 앱)과 훅과 흘러나오는 조각은 돌려주지 않는다. 다른 도구의 결과에는 작업 폴더의 내용이 담긴다.
 * ⚠ 턴은 사용자 메시지(`user.said`)부터 다음 메시지 앞까지다. 첫 메시지보다 앞에 적힌 이벤트는 첫 턴에 붙인다.
 * ⚠ 칸 이름은 밖의 개발자가 읽으므로 웹훅과 같이 snake_case 다. `at` 은 세션이 열린 뒤의 ms 다.
 */
export type AppMessage =
    | { readonly role: "user"; readonly text: string; readonly at: number }
    | { readonly role: "assistant"; readonly text: string; readonly at: number }
    | {
        readonly role: "tool";
        readonly tool_use_id: string;
        readonly tool: string;
        readonly input: Readonly<Record<string, unknown>>;
        readonly output?: string;
        readonly is_error?: boolean;
        readonly at: number;
    };

export interface AppConversation
{
    readonly scope: "turns" | "own_calls";
    readonly messages: ReadonlyArray<AppMessage>;
}

export interface StoredEvent
{
    readonly at: number;
    readonly event: SessionEvent;
}

const turnsOf = (events: ReadonlyArray<StoredEvent>): ReadonlyArray<ReadonlyArray<StoredEvent>> =>
    events.reduce<Array<Array<StoredEvent>>>((turns, stored) =>
    {
        if (stored.event.kind === "user.said" || turns.length === 0)
        {
            return [...turns, [stored]];
        }

        turns.at(-1)?.push(stored);

        return turns;
    }, []);

/** 턴 하나를 앱의 메시지로 옮긴다. `own` 은 그 앱의 도구인지, `wide` 는 사용자 메시지와 답까지 넣는지 */
const messagesOf = (turn: ReadonlyArray<StoredEvent>, own: (name: string) => string | undefined, wide: boolean): ReadonlyArray<AppMessage> =>
{
    const results = new Map(turn.flatMap((stored) => (stored.event.kind === "tool.returned" ? [[stored.event.toolUseId, stored.event] as const] : [])));

    return turn.flatMap((stored): ReadonlyArray<AppMessage> =>
    {
        const event = stored.event;

        switch (event.kind)
        {
            case "user.said":
                return wide ? [{ role: "user", text: event.text, at: stored.at }] : [];
            case "assistant.text":
                return wide ? [{ role: "assistant", text: event.text, at: stored.at }] : [];
            case "tool.called":
            {
                const tool = own(event.name);
                const result = results.get(event.toolUseId);

                return tool === undefined
                    ? []
                    : [{
                        role: "tool",
                        tool_use_id: event.toolUseId,
                        tool,
                        input: event.input,
                        ...(result === undefined ? {} : { output: result.output, is_error: result.isError }),
                        at: stored.at,
                    }];
            }
            default:
                return [];
        }
    });
};

export const conversationFor = (app: Pick<AppManifest, "id" | "permissions">, events: ReadonlyArray<StoredEvent>): AppConversation =>
{
    const wide = hasPermission(app, "conversation.read");
    const own = (name: string): string | undefined =>
    {
        const found = appToolOf(name);

        return found?.appId === app.id ? found.tool : undefined;
    };
    const touched = turnsOf(events).filter((turn) => turn.some((stored) => stored.event.kind === "tool.called" && own(stored.event.name) !== undefined));

    return { scope: wide ? "turns" : "own_calls", messages: touched.flatMap((turn) => messagesOf(turn, own, wide)) };
};
