import { expect, test } from "@playwright/test";

import { openProject } from "./helpers";

/**
 * 메모리 탭의 건강도와 상태 표시(2026-11-06). 프로젝트 공간에 MEMORY.md 와 메모리 파일을 쓰면 프로젝트 화면 「컨텍스트」 탭 드라이브의 「메모리」 맨 위에
 * 점수와 제안이 서고, 고정한 파일에는 「고정됨」이 붙는다. 팀 공간은 팀과 함께 걷었다(2026-11-20).
 *
 * ⚠ 충돌(`contested`)은 정리기가 실물 모드에서만 남기므로 여기서 재지 않는다. 선택는 커널의 `resolveContest` 테스트가 잰다.
 */
test("메모리 탭이 공간의 건강도와 제안을 보이고, 고정한 파일에 표시를 단다", async ({ page, request }) =>
{
    const project = await openProject(request, { name: `메모리 ${Date.now()}` });
    const write = async (path: string, content: string): Promise<void> =>
    {
        const response = await request.put(`/api/drive/file?space=${encodeURIComponent(`project:${project.id}`)}`, { data: { path, content, baseVersion: 0 } });

        expect(response.status(), await response.text()).toBe(201);
    };

    await write("memory/MEMORY.md", "# 프로젝트\n\n- [[배포]]: 배포 순서\n- [[없는 파일]]\n");
    await write("memory/배포.md", "---\nname: 배포\ndescription: 배포할 때 읽는다\ntype: reference\npinned: true\n---\n\n금요일에는 배포하지 않는다.\n");
    await write("memory/회의.md", "---\nname: 회의\n---\n\n회의는 화요일이다.\n");

    // ⚠ 주소가 메모리 파일을 가리키면 「컨텍스트」 탭 드라이브의 「메모리」로 연다
    await page.goto(`/projects/${project.id}?file=${encodeURIComponent("memory/MEMORY.md")}`);

    const health = page.getByRole("region", { name: "메모리 건강도" });

    await expect(health).toContainText("점");
    await expect(health).toContainText("설명이 없는 파일이 1개 있어요.");
    await expect(health).toContainText("핵심 메모리가 가리키는 파일 1개를 찾지 못했어요. (없는 파일)");
    await expect(health).toContainText("핵심 메모리가 가리키지 않는 파일이 1개 있어요.");

    const files = page.getByRole("navigation", { name: "메모리 파일" });

    await expect(files.getByRole("button", { name: /배포/ })).toContainText("고정됨");
    await expect(files.getByRole("button", { name: /회의/ })).not.toContainText("고정됨");
});
