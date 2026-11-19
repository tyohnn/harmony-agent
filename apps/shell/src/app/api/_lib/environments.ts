import type { EnvironmentWrite } from "@os-playground/kernel";

/**
 * 환경을 만들거나 고친 답. 검사에 걸리면 400 과 고칠 곳, 비밀을 바꿀 수 없는 사람이면 403, 비밀을 봉인할 키가 없으면 503 이다.
 * 다른 사람이 만든 프로젝트의 코디네이터가 가리키는 환경의 컴퓨터 · 설정을 바꾸면 403 `view-only` 다(보안 리뷰 2026-11-18).
 *
 * ⚠ 답의 환경은 비밀의 이름 · 호스트 · 헤더만 싣는다. 값도 봉인한 글도 어느 답에도 없다(2026-11-08).
 */
export const environmentWritten = (written: EnvironmentWrite, status: 200 | 201): Response =>
{
    switch (written.kind)
    {
        case "invalid":
            return Response.json({ error: "고칠 곳이 있어요.", issues: written.issues }, { status: 400 });
        case "secrets_forbidden":
            return Response.json({ error: "비밀은 조직 소유자와 이 환경을 만든 사람만 바꿀 수 있어요." }, { status: 403 });
        case "view-only":
            return Response.json({ error: "다른 사람이 만든 프로젝트가 쓰는 환경이라 컴퓨터와 설정은 그 사람만 바꿀 수 있어요.", reason: "view-only" }, { status: 403 });
        case "sealed_unavailable":
            return Response.json({ error: "비밀을 저장하지 못했어요. 운영자에게 알려 주세요." }, { status: 503 });
        case "saved":
            return Response.json(written.environment, { status });
    }
};
