import { personName, subjectOf } from "@os-playground/session";

/**
 * 채널에서 사람을 멘션한 말의 알림(2026-11-09). 사람이 채널 본문이나 스레드 답글에 `@이름` 을 적으면 멘션한 사람마다 받은편지함에 알림 하나가 선다.
 *
 * ⚠ 받는 사람은 그 채널의 구성원 사람뿐이다. 커널이 구성원을 선택해 넘기고, 호출한 사람 자신은 뺀다.
 * ⚠ 받는 에이전트(`routeOf`)와 따로 선택한다. 에이전트와 사람의 이름이 같으면 에이전트가 받고 사람에게도 알린다.
 * ⚠ 에이전트가 쓴 답의 `@이름` 은 알리지 않는다(사람의 결정, 2026-11-09). 모델이 잘못 멘션하면 알림이 쏟아진다.
 */

/** 알림의 제목 · 본문의 상한. `@os-playground/apps` 의 `readNotice` 와 DB 의 `notification` 제약과 짝이다 */
const TITLE_LIMIT = 80;
const BODY_LIMIT = 1000;

const atWordStart = (text: string, at: number): boolean => at === 0 || /\s/.test(text[at - 1] ?? "");

/** 본문에서 호출한 사람들(번호). 먼저 호출한 턴이고 한 번씩이며, 같은 위치에서 둘이 맞으면 이름이 긴 쪽이다. 호출한 사람 자신은 뺀다 */
export const mentionedPeople = (text: string, people: ReadonlyArray<{ readonly userId: string; readonly name: string }>, senderId: string): ReadonlyArray<string> =>
{
    const longestFirst = [...people].filter((person) => person.name !== "").sort((left, right) => right.name.length - left.name.length);
    const found: Array<string> = [];

    for (let at = text.indexOf("@"); at >= 0; at = text.indexOf("@", at + 1))
    {
        const person = atWordStart(text, at) ? longestFirst.find((each) => text.startsWith(each.name, at + 1)) : undefined;

        if (person !== undefined && person.userId !== senderId && !found.includes(person.userId))
        {
            found.push(person.userId);
        }
    }

    return found;
};

const clip = (text: string, limit: number): string => (text.length <= limit ? text : `${text.slice(0, limit - 1)}…`);

/** 멘션 알림의 제목과 본문. 채널 이름이 길면 제목에서 줄이고, 본문은 1000자 안으로 줄인다 */
export const mentionNotice = ({ by, channelName, text }: { readonly by: string; readonly channelName: string; readonly text: string }): { readonly title: string; readonly body: string } =>
{
    const head = `${subjectOf(personName(by))} #`;
    const tail = "에서 호출했어요";

    return { title: `${head}${clip(channelName, TITLE_LIMIT - head.length - tail.length)}${tail}`, body: clip(text.trim(), BODY_LIMIT) };
};
