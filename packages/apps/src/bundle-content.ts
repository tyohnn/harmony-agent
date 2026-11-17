/**
 * 스토어 상세의 「내용」 탭에 보이는 패키지의 텍스트 파일(2026-11-11). 업로드한 ZIP 의 텍스트 파일 가운데 사람이 읽어 되는 것만 버전에 담는다.
 *
 * ⚠ **허용 목록이다.** `README` · `LICENSE` · `skills/` 아래의 텍스트만 담고, `plugin.json` · `mcp.json` 은 담지 않는다. 버전은 모든 조직이 읽는데
 *    `plugin.json` 의 확장 칸에 리뷰 계정이 있을 수 있고 `mcp.json` 에 헤더나 키가 있을 수 있다. 목록에 없는 새 파일은 기본으로 가려진다.
 * ⚠ `commands/` 는 담지 않는다. 이 제품에는 명령이 없어 내용 탭에 보일 이유가 없다(2026-11-11, 사람의 결정).
 * ⚠ 합쳐 `CONTENT_BYTES_LIMIT` 까지다. 한도를 넘는 파일부터 뺀다(경로 차례).
 */
export const CONTENT_BYTES_LIMIT = 1024 * 1024;

const ALLOWED = [/^README(\.(md|txt|rst))?$/i, /^LICENSE(\.(md|txt))?$/i, /^skills\/.+\.(md|txt)$/i];

const ENCODER = new TextEncoder();

export const publicContentFiles = (files: ReadonlyMap<string, string>): Readonly<Record<string, string>> =>
{
    const picked: Record<string, string> = {};
    let total = 0;

    for (const [path, body] of [...files].filter(([path]) => ALLOWED.some((rule) => rule.test(path)) && !path.split("/").some((part) => part.startsWith("."))).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)))
    {
        const size = ENCODER.encode(body).length;

        if (total + size > CONTENT_BYTES_LIMIT)
        {
            continue;
        }

        total += size;
        picked[path] = body;
    }

    return picked;
};
