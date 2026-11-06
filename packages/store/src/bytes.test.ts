import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { driveObjectKey } from "@os-playground/collab";
import { byteStoreContract } from "@os-playground/collab/contract-bytes";
import { describe, expect, it } from "vitest";

import { chooseByteStore } from "./bytes-choose";
import { localBytes } from "./bytes-local";
import { supabaseBytes } from "./bytes-supabase";

/**
 * 바이트 저장소의 어댑터 둘. 로컬은 임시 폴더에서, Supabase Storage 는 Storage 의 REST 를 흉내 낸 `fetch` 로 잰다. 원격에는 붙지 않는다.
 */
interface Seen
{
    readonly method: string;
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
}

const BASE = "https://ref.supabase.co/storage/v1";

/** Storage 의 REST 흉내. 비공개 버킷 하나를 지도에 두고, 서버 열쇠가 없는 부름은 400 으로 막는다 */
const fakeStorage = (bucket: string, key: string): { readonly fetch: typeof fetch; readonly seen: Array<Seen>; readonly objects: Map<string, Uint8Array> } =>
{
    const objects = new Map<string, Uint8Array>();
    const seen: Array<Seen> = [];
    const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

    const handle = async (url: string, init: RequestInit = {}): Promise<Response> =>
    {
        const method = init.method ?? "GET";
        const headers = Object.fromEntries(new Headers(init.headers).entries());

        seen.push({ method, url, headers });

        if (headers.apikey !== key)
        {
            return json(400, { statusCode: "403", error: "Unauthorized", message: "Invalid Compact JWS" });
        }

        const path = url.slice(BASE.length);
        const match = (prefix: string): string | undefined => (path.startsWith(`${prefix}/${bucket}/`) ? decodeURIComponent(path.slice(prefix.length + bucket.length + 2).split("?")[0] ?? "") : undefined);
        const signed = match("/object/sign");
        const read = match("/object/authenticated");
        const object = signed === undefined && read === undefined ? match("/object") : undefined;

        if (signed !== undefined && method === "POST")
        {
            return objects.has(signed) ? json(200, { signedURL: `/object/sign/${bucket}/${signed}?token=t` }) : json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
        }

        if (read !== undefined && method === "GET")
        {
            const found = objects.get(read);

            return found === undefined ? json(400, { statusCode: "404", error: "not_found", message: "Object not found" }) : new Response(found.slice(), { status: 200 });
        }

        if (object !== undefined && method === "POST")
        {
            if (objects.has(object) && headers["x-upsert"] !== "true")
            {
                return json(400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
            }

            objects.set(object, new Uint8Array(await new Response(init.body).arrayBuffer()));

            return json(200, { Key: `${bucket}/${object}` });
        }

        if (object !== undefined && method === "DELETE")
        {
            const had = objects.delete(object);

            return had ? json(200, { message: "Successfully deleted" }) : json(400, { statusCode: "404", error: "not_found", message: "Object not found" });
        }

        return json(400, { statusCode: "400", error: "invalid", message: "?" });
    };

    return { fetch: (input, init) => handle(input instanceof Request ? input.url : String(input), init), seen, objects };
};

const KEY = driveObjectKey({ tenantId: "00000000-0000-4000-8000-000000000001", spaceId: "00000000-0000-4000-8000-0000000000aa", fileId: "00000000-0000-4000-8000-0000000000f1", versionId: "00000000-0000-4000-8000-000000000c01" });

describe("바이트 저장소의 계약(로컬 파일 시스템)", () =>
{
    byteStoreContract(async () => localBytes(mkdtempSync(join(tmpdir(), "drive-bytes-"))));

    it("객체 하나를 뿌리 아래 열쇠의 자리에 파일 하나로 둔다", async () =>
    {
        const root = mkdtempSync(join(tmpdir(), "drive-bytes-"));

        await localBytes(root).put(KEY, new Uint8Array([1, 2, 3]), "application/octet-stream");

        expect(readdirSync(join(root, ...KEY.split("/").slice(0, -1)))).toEqual([KEY.split("/").at(-1)]);
    });
});

describe("바이트 저장소의 계약(Supabase Storage 흉내)", () =>
{
    byteStoreContract(async () => supabaseBytes({ url: "https://ref.supabase.co/", key: "sb_secret_test", bucket: "drive", fetch: fakeStorage("drive", "sb_secret_test").fetch }));
});

describe("Supabase Storage 어댑터", () =>
{
    it("올리기는 덮어쓰지 않게(x-upsert: false) 미디어 형식과 함께 비공개 버킷에 보내고, 받기는 authenticated 길로 받는다", async () =>
    {
        const storage = fakeStorage("drive", "sb_secret_test");
        const bytes = supabaseBytes({ url: "https://ref.supabase.co", key: "sb_secret_test", bucket: "drive", fetch: storage.fetch });

        await bytes.put(KEY, new Uint8Array([1, 2, 3]), "image/png");
        await bytes.get(KEY);

        expect(storage.seen.map((call) => [call.method, call.url])).toEqual([["POST", `${BASE}/object/drive/${KEY}`], ["GET", `${BASE}/object/authenticated/drive/${KEY}`]]);
        expect(storage.seen[0]?.headers).toMatchObject({ "content-type": "image/png", "x-upsert": "false" });
    });

    it("새 서버 열쇠(sb_secret_)는 apikey 머리에만 싣고, 옛 service_role 열쇠(JWT)는 Authorization 에도 싣는다", async () =>
    {
        const fresh = fakeStorage("drive", "sb_secret_test");
        const legacy = fakeStorage("drive", "eyJ.legacy.jwt");

        await supabaseBytes({ url: "https://ref.supabase.co", key: "sb_secret_test", bucket: "drive", fetch: fresh.fetch }).get(KEY);
        await supabaseBytes({ url: "https://ref.supabase.co", key: "eyJ.legacy.jwt", bucket: "drive", fetch: legacy.fetch }).get(KEY);

        expect(fresh.seen[0]?.headers.authorization).toBeUndefined();
        expect(legacy.seen[0]?.headers.authorization).toBe("Bearer eyJ.legacy.jwt");
    });

    it("서명한 주소는 받은 시간만큼 살게 묻고, Storage 의 주소에 내려받을 이름을 붙여 돌려준다", async () =>
    {
        const storage = fakeStorage("drive", "sb_secret_test");
        const bytes = supabaseBytes({ url: "https://ref.supabase.co", key: "sb_secret_test", bucket: "drive", fetch: storage.fetch });

        await bytes.put(KEY, new Uint8Array([1]), "application/pdf");

        expect(await bytes.signedUrl(KEY, 60, "보고서.pdf")).toBe(`${BASE}/object/sign/drive/${KEY}?token=t&download=${encodeURIComponent("보고서.pdf")}`);
        expect(storage.seen.at(-1)).toMatchObject({ method: "POST", url: `${BASE}/object/sign/drive/${KEY}` });
    });

    it("Storage 가 거절하면 상태 번호만 적은 오류로 던지고, 열쇠는 오류 글에 넣지 않는다", async () =>
    {
        const bytes = supabaseBytes({ url: "https://ref.supabase.co", key: "sb_secret_wrong", bucket: "drive", fetch: fakeStorage("drive", "sb_secret_test").fetch });
        const failed = await bytes.put(KEY, new Uint8Array([1]), "image/png").then(() => "", (error: Error) => error.message);

        expect(failed).toMatch(/400/);
        expect(failed).not.toMatch(/sb_secret/);
    });
});

describe("바이트 저장소 고르기", () =>
{
    const root = "/repo";

    it("개발에서 아무것도 적지 않으면 저장소의 .sessions/bytes 에 두는 로컬 어댑터다", () =>
    {
        expect(chooseByteStore({ NODE_ENV: "development" }, root)).toMatchObject({ ok: true, bytes: { kind: "local" } });
    });

    it("Supabase 주소와 서버 열쇠가 있으면 적지 않아도 Supabase Storage 이고, DRIVE_BYTES=supabase 인데 열쇠가 없으면 닫는다", () =>
    {
        expect(chooseByteStore({ NODE_ENV: "production", SUPABASE_URL: "https://ref.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_x" }, root)).toMatchObject({ ok: true, bytes: { kind: "supabase" } });
        expect(chooseByteStore({ NODE_ENV: "development", DRIVE_BYTES: "supabase", SUPABASE_URL: "https://ref.supabase.co" }, root)).toMatchObject({ ok: false, bytes: { kind: "closed" } });
    });

    it("프로덕션에서는 로컬 어댑터가 저절로 켜지지 않고, Vercel 에서는 DRIVE_BYTES=local 을 적어도 켜지지 않는다. e2e 의 next start 는 적으면 켠다", async () =>
    {
        const unset = chooseByteStore({ NODE_ENV: "production" }, root);
        const vercel = chooseByteStore({ NODE_ENV: "production", VERCEL: "1", DRIVE_BYTES: "local" }, root);

        expect(unset).toMatchObject({ ok: false, bytes: { kind: "closed" } });
        expect(vercel).toMatchObject({ ok: false, bytes: { kind: "closed" } });
        expect(chooseByteStore({ NODE_ENV: "production", DRIVE_BYTES: "local" }, root)).toMatchObject({ ok: true, bytes: { kind: "local" } });
        await expect(vercel.bytes.put(KEY, new Uint8Array([1]), "image/png")).rejects.toThrow(/Vercel/);
    });
});
