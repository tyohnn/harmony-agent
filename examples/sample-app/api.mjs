// 본보기 앱이 9단계의 앱 API 를 호출하는 자리. 도구 다섯이 창이 실어 준 키 하나로 앱을 호출한 고용한 에이전트의 메모리 · 드라이브와 조직의
// 받은편지함 · 재실행을 호출한다.
//
// | 도구 | 호출하는 API | 필요한 권한 |
// |---|---|---|
// | `remember_preference` | `PUT memory` | `memory.write` |
// | `recall_preferences` | `GET memory` | `memory.read` |
// | `save_cards` | `GET drive` → `PUT drive` | `drive.read` · `drive.write` |
// | `notify_people` | `POST notify` | `notify` |
// | `schedule_reminder` | `POST schedule` | `schedule` |
//
// ⚠ 키의 `apiUrl` 아래에 API 가 선다. 헤더 `Authorization: Bearer <토큰>` 은 읽기 API 와 같다.
// ⚠ 창이 거절하면(403 등) 창이 준 해요체 글을 도구의 답으로 그대로 돌려준다. 사람이 무엇을 허용하면 되는지가 그 글에 있다.
// ⚠ 메모리는 앱의 폴더(`apps/<앱>/`) 안에만 쓴다. 창이 경로를 그 폴더로 옮겨 적으므로 여기서는 파일 이름만 준다.

const PREFERENCES = "preferences.md";
const CARDS_FILE = "할-일-카드.md";
const DAY_MINUTES = 24 * 60;

const appTool = (name, title, description, inputSchema, readOnly) => ({
    name,
    title,
    description,
    inputSchema,
    annotations: { readOnlyHint: readOnly, destructiveHint: false, openWorldHint: false },
    _meta: { ui: { visibility: ["model", "app"] }, "openai/widgetAccessible": true },
});

const tools = [
    appTool("remember_preference", "취향 기억하기", "Remember the user's to-do preference in the calling agent's memory.", { type: "object", properties: { note: { type: "string" } } }, false),
    appTool("recall_preferences", "취향 읽기", "Read the to-do preference this app remembered in the calling agent's memory.", { type: "object", properties: {} }, true),
    appTool("save_cards", "카드 목록 저장하기", "Save the card list as a markdown file in a drive space the calling agent can write.", { type: "object", properties: { cards: { type: "array", items: { type: "object" } } } }, false),
    appTool("notify_people", "알리기", "Notify the people of the organization that the to-do cards were tidied up.", { type: "object", properties: { cards: { type: "array", items: { type: "object" } } } }, false),
    appTool("schedule_reminder", "재실행", "Ask the host to wake the calling agent once later to look at the cards again.", { type: "object", properties: { minutes: { type: "number" }, note: { type: "string" } } }, false),
];

const callHost = async (grant, method, path, body) =>
{
    const response = await fetch(`${grant.apiUrl}/${path}`, {
        method,
        headers: { authorization: `Bearer ${grant.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const payload = await response.json().catch(() => ({}));

    return { ok: response.ok, status: response.status, body: payload };
};

const answer = (text, structuredContent) => ({ content: [{ type: "text", text }, { type: "text", text: JSON.stringify(structuredContent) }], structuredContent });

const refused = (reply) => ({
    content: [{ type: "text", text: typeof reply.body?.error === "string" ? reply.body.error : `창이 받지 않았어요(${reply.status}).` }],
    structuredContent: { ok: false, status: reply.status, permission: reply.body?.permission ?? null },
    isError: true,
});

const NO_GRANT = { content: [{ type: "text", text: "이 창은 앱 API 를 호출할 키를 주지 않았어요." }], isError: true };

/** 화면이 보낸 카드를 믿을 수 있는 모양으로만 남긴다 */
const cardsOf = (given, board) =>
    (Array.isArray(given) ? given : board)
        .filter((card) => card && typeof card.title === "string")
        .map((card) => ({ title: card.title.slice(0, 200), done: card.done === true }));

const markdownOf = (cards) => `${["# 할 일 카드", "", ...cards.map((card) => `- [${card.done ? "x" : " "}] ${card.title}`)].join("\n")}\n`;

const call = async (name, args, grant, board) =>
{
    if (!tools.some((tool) => tool.name === name))
    {
        return undefined;
    }

    if (grant === undefined)
    {
        return NO_GRANT;
    }

    switch (name)
    {
        case "remember_preference":
        {
            const note = String(args.note ?? "").trim() || "카드는 아침에 정리해요.";
            const reply = await callHost(grant, "PUT", "memory", { path: PREFERENCES, content: `# 취향\n\n${note}\n` });

            return reply.ok ? answer("취향을 기억했어요.", { ok: true, path: reply.body.path }) : refused(reply);
        }
        case "recall_preferences":
        {
            const reply = await callHost(grant, "GET", "memory");
            const path = reply.ok ? reply.body.memories.map((memory) => memory.path).find((found) => found.startsWith("apps/") && found.endsWith(`/${PREFERENCES}`)) : undefined;

            if (!reply.ok)
            {
                return refused(reply);
            }

            if (path === undefined)
            {
                return answer("아직 기억한 취향이 없어요.", { ok: true, preference: null });
            }

            const read = await callHost(grant, "GET", `memory?path=${encodeURIComponent(path)}`);

            return read.ok ? answer(`기억한 취향: ${read.body.content.trim()}`, { ok: true, preference: read.body.content }) : refused(read);
        }
        case "save_cards":
        {
            const spaces = await callHost(grant, "GET", "drive");

            if (!spaces.ok)
            {
                return refused(spaces);
            }

            const target = spaces.body.spaces.find((space) => space.writable);

            if (target === undefined)
            {
                return { content: [{ type: "text", text: "이 에이전트가 쓸 수 있는 드라이브 공간이 없어요." }], isError: true };
            }

            const reply = await callHost(grant, "PUT", "drive", { space: target.space, path: CARDS_FILE, content: markdownOf(cardsOf(args.cards, board)) });

            return reply.ok ? answer(`「${target.name}」에 카드 목록을 저장했어요.`, { ok: true, space: target.space, path: CARDS_FILE, version: reply.body.version ?? null }) : refused(reply);
        }
        case "notify_people":
        {
            const cards = cardsOf(args.cards, board);
            const left = cards.filter((card) => !card.done).map((card) => card.title);
            const reply = await callHost(grant, "POST", "notify", { title: "할 일 카드를 정리했어요", body: left.length === 0 ? "남은 카드가 없어요." : `남은 카드: ${left.join(", ")}` });

            return reply.ok ? answer("사람들에게 알렸어요.", { ok: true, id: reply.body.id }) : refused(reply);
        }
        case "schedule_reminder":
        {
            const minutes = Number(args.minutes) > 0 ? Math.round(Number(args.minutes)) : DAY_MINUTES;
            const at = new Date(Date.now() + minutes * 60_000).toISOString();
            const reply = await callHost(grant, "POST", "schedule", { at, note: String(args.note ?? "남은 할 일 카드를 다시 봐 주세요.") });

            return reply.ok ? answer(minutes === DAY_MINUTES ? "내일 이때 다시 실행할게요." : `${minutes}분 뒤에 다시 실행할게요.`, { ok: true, id: reply.body.id, at }) : refused(reply);
        }
        default:
            return undefined;
    }
};

export const appApi = { tools, call };
