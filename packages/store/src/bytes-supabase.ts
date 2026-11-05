import { validObjectKey, type ByteStore } from "@os-playground/agents";

/**
 * 바이트 저장소의 Supabase Storage 어댑터. Storage 의 REST(`/storage/v1/object/…`)를 서버 열쇠로 부른다. supabase-js 를 들이지 않는다.
 *
 * | 연산 | 부르는 것 |
 * |---|---|
 * | 두기 | `POST /object/<버킷>/<열쇠>` · `x-upsert: false`(있는 자리면 Storage 가 400 「Asset Already Exists」로 거절한다) |
 * | 받기 | `GET /object/authenticated/<버킷>/<열쇠>`(비공개 버킷) |
 * | 지우기 | `DELETE /object/<버킷>/<열쇠>`. 표(`storage.objects`)를 SQL 로 지우면 바이트가 남으므로 늘 API 로 지운다 |
 * | 서명한 주소 | `POST /object/sign/<버킷>/<열쇠>` · `{ expiresIn }` → `{ signedURL }`. `download` 를 붙이면 그 이름으로 받게 한다 |
 *
 * ⚠ **버킷은 비공개이고 서버만 부른다.** 서버 열쇠는 Storage 의 RLS 를 지나치므로 `storage.objects` 에 정책을 두지 않는다(모두 거절과 같다).
 *    누가 무엇을 읽는지는 커널의 드라이브 API 가 판정한 뒤에 이 어댑터를 부른다.
 * ⚠ **새 열쇠(`sb_secret_…`)는 `apikey` 머리에만 싣는다.** JWT 가 아니라서 `Authorization: Bearer` 로 보내면 JWT 로 읽으려다 실패한다. 옛
 *    `service_role` 열쇠(JWT)는 두 머리에 함께 싣는다.
 * ⚠ 열쇠 · 응답 본문은 오류 글에 넣지 않는다. 상태 번호만 적는다.
 * ⚠ 원격에는 붙지 않고 `fetch` 를 흉내 낸 단위 테스트로만 잰다. 버킷은 사람이 만든다(`docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-장부는-자리만-든다.md`).
 */
export interface SupabaseBytesOptions
{
    /** 프로젝트 주소(`https://<ref>.supabase.co`) */
    readonly url: string;
    /** 서버 열쇠. `sb_secret_…` 이나 옛 `service_role` */
    readonly key: string;
    readonly bucket: string;
    readonly fetch?: typeof fetch;
}

/** 지운 뒤에도 바뀌지 않는 객체라 오래 담아 둬도 된다(열쇠마다 판 하나) */
const IMMUTABLE = "max-age=31536000";

const notFound = async (response: Response): Promise<boolean> =>
{
    if (response.status === 404)
    {
        return true;
    }

    // ⚠ Storage 는 없는 객체를 400 과 본문의 `statusCode: "404"` · `error: "not_found"` 로 답하기도 한다
    if (response.status !== 400)
    {
        return false;
    }

    const body = await response.text().catch(() => "");

    return /"statusCode"\s*:\s*"404"|not_found|not found/i.test(body);
};

export const supabaseBytes = (options: SupabaseBytesOptions): ByteStore =>
{
    const base = `${options.url.replace(/\/+$/, "")}/storage/v1`;
    const send = options.fetch ?? fetch;
    const auth: Record<string, string> = options.key.startsWith("sb_") ? { apikey: options.key } : { apikey: options.key, Authorization: `Bearer ${options.key}` };
    const objectPath = (key: string): string => `${encodeURIComponent(options.bucket)}/${key}`;

    const checked = (key: string): void =>
    {
        if (!validObjectKey(key))
        {
            throw new Error(`바이트 저장소가 받지 않는 열쇠예요: ${key}`);
        }
    };

    return {
        kind: "supabase",
        put: async (key, bytes, mediaType) =>
        {
            checked(key);

            const response = await send(`${base}/object/${objectPath(key)}`, {
                method: "POST",
                headers: { ...auth, "Content-Type": mediaType, "x-upsert": "false", "cache-control": IMMUTABLE },
                body: new Blob([bytes.slice()], { type: mediaType }),
            });

            if (!response.ok)
            {
                throw new Error(`Supabase Storage 가 올리기를 거절했어요(${response.status}).`);
            }
        },
        get: async (key) =>
        {
            if (!validObjectKey(key))
            {
                return undefined;
            }

            const response = await send(`${base}/object/authenticated/${objectPath(key)}`, { headers: auth });

            if (response.ok)
            {
                return new Uint8Array(await response.arrayBuffer());
            }

            if (await notFound(response))
            {
                return undefined;
            }

            throw new Error(`Supabase Storage 에서 받지 못했어요(${response.status}).`);
        },
        remove: async (key) =>
        {
            if (!validObjectKey(key))
            {
                return;
            }

            const response = await send(`${base}/object/${objectPath(key)}`, { method: "DELETE", headers: auth });

            if (!response.ok && !(await notFound(response)))
            {
                throw new Error(`Supabase Storage 에서 지우지 못했어요(${response.status}).`);
            }
        },
        signedUrl: async (key, seconds, download) =>
        {
            checked(key);

            const response = await send(`${base}/object/sign/${objectPath(key)}`, {
                method: "POST",
                headers: { ...auth, "Content-Type": "application/json" },
                body: JSON.stringify({ expiresIn: Math.max(1, Math.floor(seconds)) }),
            });

            if (!response.ok)
            {
                throw new Error(`Supabase Storage 가 주소에 서명하지 않았어요(${response.status}).`);
            }

            const body: unknown = await response.json();
            const signed = typeof body === "object" && body !== null && "signedURL" in body && typeof body.signedURL === "string" ? body.signedURL : undefined;

            if (signed === undefined)
            {
                throw new Error("Supabase Storage 의 서명한 주소를 읽지 못했어요.");
            }

            const url = `${base}${signed.startsWith("/") ? "" : "/"}${signed}`;

            return download === undefined ? url : `${url}${url.includes("?") ? "&" : "?"}download=${encodeURIComponent(download)}`;
        },
    };
};
