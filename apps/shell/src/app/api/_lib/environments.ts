import type { EnvironmentWrite } from "@os-playground/kernel";

/**
 * 환경을 만들거나 고친 답. 검사에 걸리면 400 과 고칠 곳, 비밀을 봉인할 키가 없으면 503 이다. 남의 환경은 창구가 먼저 404 로 답한다(2026-11-19, 환경은 사람의 것).
 *
 * ⚠ 답의 환경은 비밀의 이름 · 호스트 · 헤더만 싣는다. 값도 봉인한 글도 어느 답에도 없다(2026-11-08).
 */
export const environmentWritten = (written: EnvironmentWrite, status: 200 | 201): Response =>
{
    switch (written.kind)
    {
        case "invalid":
            return Response.json({ error: "고칠 곳이 있어요.", issues: written.issues }, { status: 400 });
        case "no_owner":
            return Response.json({ error: "로그인한 사람만 환경을 만들 수 있어요." }, { status: 403 });
        case "sealed_unavailable":
            return Response.json({ error: "비밀을 저장하지 못했어요. 운영자에게 알려 주세요." }, { status: 503 });
        case "saved":
            return Response.json(written.environment, { status });
    }
};
