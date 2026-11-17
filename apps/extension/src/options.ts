import { connectionIssue } from "./snapshot";

/**
 * 확장의 설정 화면. 셸 주소와 잇기 키를 받아 `chrome.storage.local` 에 두고, 그 주소에만 닿을 권한을 청한다.
 * ⚠ 권한은 그 셸의 출처 하나만 청한다(`optional_host_permissions` 가운데). 다른 사이트에 닿을 권한은 받지 않는다.
 */
const field = (id: string): HTMLInputElement =>
{
    const found = document.getElementById(id);

    if (!(found instanceof HTMLInputElement))
    {
        throw new Error(`칸이 없다: ${id}`);
    }

    return found;
};

const show = (text: string): void =>
{
    const status = document.getElementById("status");

    if (status !== null)
    {
        status.textContent = text;
    }
};

const load = async (): Promise<void> =>
{
    const stored: Record<string, unknown> = await chrome.storage.local.get(["server", "token"]);

    field("server").value = typeof stored.server === "string" ? stored.server : "";
    show(typeof stored.token === "string" && stored.token !== "" ? "에이전트가 이 브라우저를 쓸 수 있어요." : "아직 연결하지 않았어요.");
};

const save = async (): Promise<void> =>
{
    const server = field("server").value.trim().replace(/\/+$/u, "");
    const token = field("token").value.trim();
    const issue = connectionIssue(server);

    if (issue !== undefined)
    {
        show(issue);

        return;
    }

    if (!token.startsWith("osb_"))
    {
        show("연결 코드를 다시 복사해 주세요.");

        return;
    }

    const origin = `${new URL(server).origin}/*`;

    if (!await chrome.permissions.request({ origins: [origin] }))
    {
        show("OS Playground 주소를 허용해야 연결할 수 있어요.");

        return;
    }

    const response = await fetch(`${server}/api/browser-links/commands?wait=0`, { headers: { authorization: `Bearer ${token}` } }).catch(() => undefined);

    if (response === undefined || response.status === 401)
    {
        show(response === undefined ? "OS Playground 에 연결하지 못했어요. 주소를 확인해 주세요." : "연결 코드가 맞지 않아요. OS Playground 에서 새로 만들어 주세요.");

        return;
    }

    await chrome.storage.local.set({ server, token });
    field("token").value = "";
    show("이제 DM의 에이전트가 이 브라우저를 쓸 수 있어요.");
};

const clear = async (): Promise<void> =>
{
    await chrome.storage.local.remove(["token"]);
    show("연결을 끊었어요.");
};

document.getElementById("save")?.addEventListener("click", () => void save());
document.getElementById("clear")?.addEventListener("click", () => void clear());
void load();
