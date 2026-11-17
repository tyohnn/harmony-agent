import { accountMissing, type ReviewAccountView } from "@os-playground/apps";
import { describe, expect, it } from "vitest";

import type { AccountView } from "./store";

import { accountFormOf, accountProblem, blankAccount, blankForm, deletable, draftBody, findingsOf, findingsText, firstMissingStep, groupCount, mcpReady, packagedOf, skillStatus, stepMissing, supportingOf, type Packaged } from "./submit-form";

const positive = Array.from({ length: 5 }, (_, index) => ({ description: `장면 ${index}`, prompt: `말 ${index}`, tool: "list_cards", expected: `보임 ${index}` }));

const negative = Array.from({ length: 3 }, (_, index) => ({ description: `안 호출할 장면 ${index}`, prompt: `딴 말 ${index}`, expected: "" }));

const packaged = (publication: Partial<Packaged["publication"]> = {}): Packaged => packagedOf({ review: { positive, negative }, publication: { countries: [], translations: {}, ...publication } });

const filled = { ...blankForm(), releaseNotes: "첫 버전이에요.", videoUrl: "https://v.example.com/demo", account: { ...blankAccount(), loginUrl: "https://app.example.com/login", username: "reviewer", password: "p" } };

describe("리뷰 정보의 단계", () =>
{
    it("케이스가 다 있고 릴리스 노트와 https 데모 영상이 있으면 빠진 단계가 없다. 나라와 번역은 비어도 된다", () =>
    {
        expect(firstMissingStep(packaged(), filled)).toBeUndefined();
        expect(stepMissing(packaged(), filled, "countries")).toBe(false);
    });

    it("이 칸이 생기기 전에 업로드한 버전은 케이스가 없어 테스트 케이스부터 빠졌다", () =>
    {
        expect(firstMissingStep(packagedOf({}), filled)).toBe("positive");
    });

    it("성공 케이스에 호출될 도구가, 실패 케이스에 시나리오가 없으면 그 단계가 빠진 것이다", () =>
    {
        const noTool = packagedOf({ review: { positive: [...positive.slice(0, 4), { prompt: "말", expected: "보임" }], negative } });
        const noScenario = packagedOf({ review: { positive, negative: [...negative.slice(0, 2), { prompt: "딴 말", expected: "" }] } });

        expect(firstMissingStep(noTool, filled)).toBe("positive");
        expect(firstMissingStep(noScenario, filled)).toBe("negative");
    });

    it("데모 영상이 없거나 https 가 아니면 보조 자료가 빠진 것이다", () =>
    {
        expect(stepMissing(packaged(), { ...filled, videoUrl: "" }, "supporting")).toBe(true);
        expect(stepMissing(packaged(), { ...filled, videoUrl: "http://v" }, "supporting")).toBe(true);
    });

    it("ZIP 에 적힌 릴리스 노트 · 데모 영상이 화면의 값보다 이기고, 초안에는 ZIP 이 비운 칸만 담는다", () =>
    {
        const fromZip = packaged({ releaseNotes: "ZIP 노트", demoRecordingUrl: "https://v.example.com/zip" });

        expect(supportingOf(fromZip, filled)).toEqual({ releaseNotes: "ZIP 노트", videoUrl: "https://v.example.com/zip", releaseNotesFromZip: true, videoFromZip: true });
        expect(firstMissingStep(fromZip, { ...blankForm(), account: filled.account })).toBeUndefined();
        expect(Object.keys(draftBody(fromZip, filled))).toEqual(["account"]);
        expect(draftBody(packaged(), { ...filled, releaseNotes: " 노트 " })).toMatchObject({ releaseNotes: "노트", videoUrl: "https://v.example.com/demo" });
    });

});

describe("리뷰 계정 단계", () =>
{
    it("아이디 · 비밀번호 방식은 로그인 주소(https) · 아이디 · 비밀번호가 있어야 하고, 저장된 비밀번호가 있으면 비워도 된다", () =>
    {
        expect(accountProblem(blankAccount())).toBe("빈 칸이 있어요: 로그인 주소 · 아이디 · 비밀번호");
        expect(accountProblem({ ...filled.account, loginUrl: "http://x" })).toBe("로그인 주소는 https:// 로 시작해 주세요.");
        expect(accountProblem({ ...filled.account, password: "", hasPassword: true })).toBeUndefined();
        expect(stepMissing(packaged(), { ...filled, account: blankAccount() }, "account")).toBe(true);
    });

    it("메일 방식은 초대했다는 확인이 있어야 한다", () =>
    {
        expect(accountProblem({ ...blankAccount(), method: "email" })).toBe("심사용 메일을 데모 워크스페이스에 초대한 뒤 체크해 주세요.");
        expect(accountProblem({ ...blankAccount(), method: "email", invited: true })).toBeUndefined();
    });

    it("초안에 담을 계정은 새로 적은 비밀번호만 담고, 메일 방식은 초대 확인만 담는다", () =>
    {
        expect(draftBody(packaged(), { ...filled, account: { ...filled.account, password: "" } }).account).toEqual({ method: "password", loginUrl: "https://app.example.com/login", tenant: "", username: "reviewer", steps: "" });
        expect(draftBody(packaged(), { ...filled, account: { ...blankAccount(), method: "email", invited: true, username: "버림" } }).account).toEqual({ method: "email", invited: true });
    });

    it("화면의 계정 판정은 커널의 accountMissing 과 같은 때에 빠졌다고 본다 — 한쪽만 고치면 어긋난다", () =>
    {
        const forms = [
            blankAccount(),
            filled.account,
            { ...filled.account, password: "", hasPassword: true },
            { ...filled.account, password: "" },
            { ...filled.account, username: "" },
            { ...blankAccount(), method: "email" as const },
            { ...blankAccount(), method: "email" as const, invited: true },
        ];
        const domainOf = (form: typeof filled.account) => (form.method === "email"
            ? { method: "email" as const, invited: form.invited }
            : { method: "password" as const, ...(form.loginUrl === "" ? {} : { loginUrl: form.loginUrl }), ...(form.username === "" ? {} : { username: form.username }), ...(form.password === "" ? {} : { password: form.password }), hasPassword: form.hasPassword });

        for (const form of forms)
        {
            expect(accountProblem(form) === undefined).toBe(accountMissing(domainOf(form)) === undefined);
        }

        // 화면이 읽는 모양(AccountView)은 커널이 내보내는 모양(ReviewAccountView)과 같아야 한다
        const view: ReviewAccountView = { method: "password", username: "r", hasPassword: true } satisfies AccountView;

        expect(accountFormOf(view).username).toBe("r");
    });

    it("저장한 계정을 다시 읽으면 비밀번호 칸은 비고 저장됐는지만 남는다", () =>
    {
        expect(accountFormOf({ method: "password", username: "r", hasPassword: true })).toEqual({ ...blankAccount(), username: "r", hasPassword: true });
        expect(accountFormOf(undefined)).toEqual(blankAccount());
    });
});

describe("발견한 것", () =>
{
    it("걸린 검사는 무리에 나뉘어 막는 것이 되고, 빠진 리뷰 정보의 단계마다 막는 것이 선다", () =>
    {
        const found = findingsOf([{ name: "domain", ok: false }, { name: "privacy", ok: false, detail: "주소가 없어요" }, { name: "skills", ok: true }], packaged(), { ...filled, videoUrl: "" });

        expect(found.map((entry) => [entry.group, entry.check])).toEqual([["mcp", "domain"], ["metadata", "privacy"], ["review", "supporting"]]);
        expect(found[1]?.text).toBe("처리방침: 주소가 없어요");
    });

    it("MCP 설정은 커넥터 · 도메인 · 주소 · 주석만 본다", () =>
    {
        expect(mcpReady([{ name: "privacy", ok: false }, { name: "domain", ok: true }])).toBe(true);
        expect(mcpReady([{ name: "annotations", ok: false }])).toBe(false);
    });

    it("복사하는 텍스트는 무리마다 헤더를 달고 막는 것을 표시한다", () =>
    {
        expect(findingsText(findingsOf([{ name: "support", ok: false }], packaged(), filled))).toBe("[메타데이터]\n- (막음) 지원 창구 검사에 걸렸어요.");
    });
});

describe("초안 삭제", () =>
{
    it("삭제할 수 있는 버전은 그 앱의 최신 버전이고 아직 내지 않은 것뿐이다", () =>
    {
        expect(deletable("b", [{ id: "b" }, { id: "a" }])).toBe(true);
        expect(deletable("a", [{ id: "b" }, { id: "a" }])).toBe(false);
        expect(deletable("b", [{ id: "b", submission: { id: "s" } }])).toBe(false);
    });

    it("스킬 검사가 걸린 파일에 그 스킬의 경로가 있을 때만 고칠 것이다", () =>
    {
        const checks = [{ name: "skills", ok: false, detail: "skills/tidy/SKILL.md: 비밀 모양의 텍스트가 있어요.", paths: ["skills/tidy/SKILL.md"] }];

        expect(skillStatus("skills/tidy/SKILL.md", checks)).toEqual({ label: "고칠 것", ok: false });
        expect(skillStatus("skills/other/SKILL.md", checks)).toEqual({ label: "통과", ok: true });
        expect(skillStatus("skills/tidy/SKILL.md", [{ name: "skills", ok: true }])).toEqual({ label: "통과", ok: true });
    });

    it("무리의 발견한 것을 센다", () =>
    {
        const found = findingsOf([{ name: "privacy", ok: false }], packaged(), filled);

        expect(groupCount(found, "metadata")).toBe(1);
        expect(groupCount(found, "skills")).toBe(0);
    });
});
