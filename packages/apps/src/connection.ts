import type { AppInstallation } from "./installation";

/**
 * 커넥터의 연결(2026-11-06). 같은 커넥터를 한 조직에 여러 계정으로 설치하면 설치 하나가 연결 하나다. 첫 연결의 앱 번호는 슬러그 그대로이고,
 * 둘째부터는 `<슬러그>-<무작위 4자>` 다. 사람이 고르는 것은 화면 이름(연결 이름)뿐이다.
 *
 * ⚠ **앱 번호에는 뜻을 싣지 않는다.** 앱 번호는 금고 · 동의 · 구독 · 기록과 도구 이름(`mcp__<번호>__<도구>`)의 열쇠라 한 번 정하면 바꾸지 않는다.
 *    뜻은 연결 이름에 두고, 연결 이름은 언제든 고친다. 모델은 차례 앞의 연결 목록에서 번호와 이름을 짝짓는다.
 * ⚠ 무작위 꼬리는 그 조직의 앱 번호와 겹치면 다시 뽑는다. 앱 번호는 조직마다 따로라 다른 조직과는 겹쳐도 된다.
 */
export interface Connection
{
    readonly appId: string;
    readonly label?: string;
}

const LABEL_LIMIT = 40;
const ID_LIMIT = 40;
const SUFFIX = 4;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export type LabelResult = { readonly ok: true; readonly label: string } | { readonly ok: false; readonly reason: string };

/** 사람이 적은 연결 이름. 앞뒤 공백을 걷고 1자부터 40자까지 받는다 */
export const readConnectionLabel = (input: unknown): LabelResult =>
{
    const label = typeof input === "string" ? input.trim() : "";

    return label === "" || [...label].length > LABEL_LIMIT
        ? { ok: false, reason: `연결 이름을 ${LABEL_LIMIT}자 안으로 적어 주세요.` }
        : { ok: true, label };
};

/** 연결의 앱 이름. 앱 목록과 승인 카드가 이 이름으로 연결을 가린다 */
export const connectionAppName = (connectorName: string, label: string | undefined): string =>
    label === undefined ? connectorName : `${connectorName} · ${label}`;

/** 무작위 꼬리 하나. 영문 소문자와 숫자 4자다 */
export const randomSuffix = (bytes: Uint8Array = crypto.getRandomValues(new Uint8Array(SUFFIX))): string =>
    [...bytes].map((byte) => ALPHABET[byte % ALPHABET.length]).join("");

/**
 * 새 연결의 앱 번호. 슬러그가 길면 줄여서 꼬리를 붙여도 앱 번호의 40자를 넘지 않게 하고, 그 조직이 이미 쓰는 번호와 겹치면 다시 뽑는다.
 *
 * ⚠ 꼬리는 영문 소문자와 숫자라 앱 번호의 규칙(`validAppId`)을 지킨다. 줄인 슬러그의 끝 하이픈은 걷어 하이픈이 겹치지 않게 한다.
 */
export const newConnectionId = (slug: string, taken: ReadonlySet<string>, draw: () => string = () => randomSuffix()): string =>
{
    const stem = slug.slice(0, ID_LIMIT - SUFFIX - 1).replace(/-+$/, "");

    for (;;)
    {
        const id = `${stem}-${draw()}`;

        if (!taken.has(id))
        {
            return id;
        }
    }
};

/** 그 커넥터에서 온 설치들. 설치한 차례로 연결이 되고, 연결 이름은 출처에 적힌 이름이다 */
export const connectionsOf = (installations: ReadonlyArray<AppInstallation>, connectorId: string): ReadonlyArray<Connection> =>
    installations
        .filter((row) => row.source?.kind === "connector" && row.source.connectorId === connectorId)
        .sort((a, b) => a.installedAt.localeCompare(b.installedAt))
        .map((row) => ({ appId: row.manifest.id, ...(row.source?.kind === "connector" && row.source.label !== undefined ? { label: row.source.label } : {}) }));

/**
 * 차례 앞에 붙일 연결 목록. 이번 차례에 싣는 앱 가운데 같은 커넥터의 연결이 둘 이상인 것만 서버 이름과 앱 이름으로 적는다. 없으면 `undefined` 다.
 *
 * ⚠ 무작위 꼬리의 앱 번호에는 뜻이 없어서, 모델은 이 목록으로 어느 연결인지 고른다. 목록은 사람의 말 쪽에 붙어 캐시한 앞머리를 흔들지 않는다.
 */
export const connectionNote = (installations: ReadonlyArray<AppInstallation>, loaded: ReadonlySet<string>): string | undefined =>
{
    const groups = new Map<string, Array<AppInstallation>>();

    for (const row of installations)
    {
        if (row.source?.kind === "connector" && loaded.has(row.manifest.id))
        {
            groups.set(row.source.connectorId, [...(groups.get(row.source.connectorId) ?? []), row]);
        }
    }

    const lines = [...groups.values()]
        .filter((rows) => rows.length > 1)
        .flatMap((rows) => rows.sort((a, b) => a.installedAt.localeCompare(b.installedAt)).map((row) => `- ${row.manifest.id}: ${row.manifest.name}`));

    return lines.length === 0
        ? undefined
        : ["<app-connections>", "같은 서비스에 연결이 여럿이에요. 도구 이름 가운데의 서버 이름으로 어느 연결인지 골라 주세요.", ...lines, "</app-connections>"].join("\n");
};
