import { describe, expect, it } from "vitest";

import { APP_APIS, chosenPermissions, consentItems, deniedReason, effectivePermissions, grantedApp, judgeApi, permissionFor, PERMISSION_COPY } from "./consent";
import { PERMISSIONS, type AppPermission } from "./manifest";

const REQUESTED: ReadonlyArray<AppPermission> = ["conversation.read", "memory.read", "memory.write", "drive.read", "drive.write", "notify", "schedule"];

describe("설치할 때의 동의", () =>
{
    it("앱이 갖는 권한은 매니페스트가 청한 것 가운데 사람이 동의한 것뿐이다. 청하지 않은 권한은 동의 기록에 있어도 갖지 않는다", () =>
    {
        const grant = { permissions: ["memory.read", "notify", "agent.wake"] satisfies ReadonlyArray<AppPermission> };

        expect(effectivePermissions(REQUESTED, grant)).toEqual(["memory.read", "notify"]);
        expect(effectivePermissions(["memory.read"], { permissions: [] })).toEqual([]);
    });

    it("동의 기록이 없는 앱(9단계 전에 설치한 앱)은 7 · 8단계에 이미 허용하던 conversation.read · agent.wake 만 갖고, 새 권한은 동의해야 갖는다", () =>
    {
        expect(effectivePermissions(["conversation.read", "memory.read", "memory.write", "agent.wake"], undefined)).toEqual(["conversation.read", "agent.wake"]);
    });

    it("동의를 거두면 그 권한은 다음 부름부터 없다. 앱의 권한은 항상 지금의 동의 기록으로 다시 셈한다", () =>
    {
        const app = { id: "sample-todo", permissions: REQUESTED };
        const before = grantedApp(app, { permissions: REQUESTED });
        const after = grantedApp(app, { permissions: REQUESTED.filter((permission) => permission !== "memory.write") });

        expect(judgeApi(before.permissions, "memory.write").ok).toBe(true);
        expect(judgeApi(after.permissions, "memory.write")).toEqual({ ok: false, permission: "memory.write", reason: "이 앱에는 「메모리 쓰기」 권한이 없어요. 앱의 권한에서 허용해 주세요." });
        expect(after.id).toBe("sample-todo");
    });

    it("사람이 선택한 권한은 청한 차례로 겹치지 않게 남기고, 청하지 않았거나 모르는 이름은 버린다", () =>
    {
        expect(chosenPermissions(["memory.read", "notify", "schedule"], ["schedule", "memory.read", "schedule", "drive.write", "everything"])).toEqual(["memory.read", "schedule"]);
    });

    it("설치할 때는 청한 권한마다 한 줄이 서고 모두 켠 채로 시작하며, 이미 설치한 앱은 지금 동의한 것만 켜져 있다", () =>
    {
        const manifest = { permissions: ["memory.write", "notify"] satisfies ReadonlyArray<AppPermission> };

        expect(consentItems(manifest, undefined, "install").map((item) => [item.permission, item.granted])).toEqual([["memory.write", true], ["notify", true]]);
        expect(consentItems(manifest, { permissions: ["notify"] }, "manage").map((item) => [item.permission, item.granted])).toEqual([["memory.write", false], ["notify", true]]);
        expect(consentItems(manifest, undefined, "manage").every((item) => !item.granted)).toBe(true);
        expect(consentItems(manifest, undefined, "install")[0]).toMatchObject({ title: "메모리 쓰기", description: PERMISSION_COPY["memory.write"].description });
    });

    it("드라이브 링크 열기(drive.open)는 앱 API 가 아니라 셸이 여는 일이라 동의 화면에만 서고, 동의 기록이 없는 앱은 갖지 않는다", () =>
    {
        expect(PERMISSION_COPY["drive.open"].title).toBe("드라이브 링크 열기");
        expect(effectivePermissions(["drive.open"], undefined)).toEqual([]);
        expect(effectivePermissions(["drive.open"], { permissions: ["drive.open"] })).toEqual(["drive.open"]);
        expect(APP_APIS.map(permissionFor)).not.toContain("drive.open");
    });

    it("drive.open 의 동의 줄은 여는 주소와 파일 형식을 적고, 파일을 열면 앱이 다운로드 주소를 받는다고 알린다", () =>
    {
        const [item] = consentItems({ permissions: ["drive.open"], opens: [{ urls: ["https://www.notion.so/*"], mediaTypes: ["application/pdf"], tool: "open" }] }, undefined, "install");

        expect(item?.description).toContain("이런 주소를 열어요: https://www.notion.so/*.");
        expect(item?.description).toContain("이런 형식의 파일을 열어요: application/pdf.");
        expect(item?.description).toContain("5분 동안 받을 수 있는 다운로드 주소");
        expect(consentItems({ permissions: ["drive.open"], opens: [{ urls: ["https://www.notion.so/*"], tool: "open" }] }, undefined, "install")[0]?.description).not.toContain("다운로드");
    });

    it("모든 권한에 사람이 읽는 이름과 해요체 한 줄 설명이 있다", () =>
    {
        for (const permission of PERMISSIONS)
        {
            expect(PERMISSION_COPY[permission].title).not.toBe("");
            expect(PERMISSION_COPY[permission].description).toMatch(/요\.$/);
        }
    });
});

describe("어느 권한이 어느 API 를 허용하나", () =>
{
    it("메모리의 목록과 읽기는 memory.read, 쓰기는 memory.write 가 허용한다", () =>
    {
        expect(permissionFor("memory.list")).toBe("memory.read");
        expect(permissionFor("memory.read")).toBe("memory.read");
        expect(permissionFor("memory.write")).toBe("memory.write");
    });

    it("드라이브의 공간 · 목록 · 읽기는 drive.read, 쓰기는 drive.write 가 허용하고, 쓰기 권한만으로는 읽지 못한다", () =>
    {
        expect(["drive.spaces", "drive.list", "drive.read"].map((api) => permissionFor(api as "drive.spaces"))).toEqual(["drive.read", "drive.read", "drive.read"]);
        expect(permissionFor("drive.write")).toBe("drive.write");
        expect(judgeApi(["drive.write"], "drive.read").ok).toBe(false);
    });

    it("알림은 notify, 재실행는 schedule 이 허용한다", () =>
    {
        expect(permissionFor("notify")).toBe("notify");
        expect(permissionFor("schedule")).toBe("schedule");
    });

    it("API 마다 허용하는 권한이 하나 있고, 동의 없이 호출할 수 있는 API 는 없다", () =>
    {
        for (const api of APP_APIS)
        {
            expect(PERMISSIONS).toContain(permissionFor(api));
            expect(judgeApi([], api).ok).toBe(false);
        }
    });

    it("거절의 텍스트는 그 권한의 이름을 들고 어디서 허용하는지 알려 준다", () =>
    {
        expect(deniedReason("notify")).toBe("이 앱에는 「알림 보내기」 권한이 없어요. 앱의 권한에서 허용해 주세요.");
    });
});
