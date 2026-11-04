/**
 * 입력칸의 규칙. 무엇을 안내하고, 어떤 열쇠가 무엇을 하는지.
 *
 * ⚠ **안내 문구는 실물 앱의 것을 그대로 쓴다**(화면 사진, 2026-11-04).
 *    - 쉴 때: 「Claude에게 질문하거나 작업을 시작하세요...」
 *    - 도는 동안: 「↵ 키로 보내기, ⌘↵ 키로 대기열에 추가하여 나중에 보내기」
 *    - 도는 동안 첨부나 발췌를 붙였을 때: 「⌘↵ 키를 눌러 대기열에 추가하세요」
 * ⚠ **도는 동안의 ↵ 와 ⌘↵ 는 이 창에서 둘 다 대기열로 간다.** 실물은 ↵ 로 보낸 말을 도는 차례에 끼워 넣는데, 이 창은
 *    차례마다 SDK 를 새로 열어 끼워 넣지 못한다(`docs/findings.md`). 대기열의 말은 「지금 보내기」로 바로 보낼 수 있다.
 */
export type KeyAction = "send" | "queue" | "newline" | "none";

export const placeholderFor = (busy: boolean, hasExtras: boolean): string =>
{
    if (!busy)
    {
        return "Claude에게 질문하거나 작업을 시작하세요...";
    }

    return hasExtras ? "⌘↵ 키를 눌러 대기열에 추가하세요" : "↵ 키로 보내기, ⌘↵ 키로 대기열에 추가하여 나중에 보내기";
};

export const keyAction = (key: { readonly key: string; readonly shiftKey: boolean; readonly metaKey: boolean; readonly ctrlKey: boolean; readonly isComposing: boolean }, busy: boolean): KeyAction =>
{
    if (key.key !== "Enter" || key.isComposing)
    {
        return "none";
    }

    if (key.shiftKey)
    {
        return "newline";
    }

    if (key.metaKey || key.ctrlKey)
    {
        return busy ? "queue" : "send";
    }

    return busy ? "queue" : "send";
};

/** 「/」 로 시작하는 동안의 슬래시 명령 찾기. 「/re」 면 `re` 로 시작하는 명령을 앞에, 들어 있는 명령을 뒤에 둔다 */
export const slashMatches = (text: string, commands: ReadonlyArray<string>): ReadonlyArray<string> | undefined =>
{
    const match = /^\/([\w:-]*)$/.exec(text);

    if (match === null)
    {
        return undefined;
    }

    const query = (match[1] ?? "").toLowerCase();
    const starts = commands.filter((command) => command.toLowerCase().startsWith(query));
    const contains = commands.filter((command) => !command.toLowerCase().startsWith(query) && command.toLowerCase().includes(query));

    return [...starts, ...contains].slice(0, 12);
};

/** 첨부 하나의 크기 한도. 넘으면 붙이지 않고 알린다 */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
