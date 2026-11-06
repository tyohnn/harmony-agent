import { describe, expect, it } from "vitest";

import { supabaseConfig } from "./supabase";

describe("Supabase 로그인의 설정", () =>
{
    it("주소와 공개 열쇠가 다 있어야 선다", () =>
    {
        expect(supabaseConfig({ NODE_ENV: "test",  SUPABASE_URL: "https://abc.supabase.co" })).toBeUndefined();
        expect(supabaseConfig({ NODE_ENV: "test",  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" })).toBeUndefined();
        expect(supabaseConfig({ NODE_ENV: "test",  SUPABASE_URL: "https://abc.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" })).toEqual({ url: "https://abc.supabase.co", key: "sb_publishable_x", secure: false });
    });

    it("NEXT_PUBLIC_ 이름도 받고, 서버 이름을 먼저 본다", () =>
    {
        expect(supabaseConfig({ NODE_ENV: "test",  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon" })?.key).toBe("anon");
        expect(supabaseConfig({ NODE_ENV: "test",  SUPABASE_URL: "https://a.supabase.co", NEXT_PUBLIC_SUPABASE_URL: "https://b.supabase.co", SUPABASE_PUBLISHABLE_KEY: "k" })?.url).toBe("https://a.supabase.co");
    });

    it("바깥 주소가 https 면 쿠키에 Secure 를 단다", () =>
    {
        expect(supabaseConfig({ NODE_ENV: "test",  SUPABASE_URL: "https://abc.supabase.co", SUPABASE_PUBLISHABLE_KEY: "k", OS_PUBLIC_URL: "https://os.example" })?.secure).toBe(true);
    });
});
