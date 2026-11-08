import { parseHosts, type CredentialDraft, type CredentialType } from "@os-playground/agents";

/**
 * 「자격 증명 넣기」 양식의 상태와, 그 상태를 보낼 초안으로 옮기는 규칙.
 *
 * ⚠ 값(`token` · `value`)은 양식 상태에만 머물고 보내는 순간에만 쓴다. 보낸 뒤에는 양식을 닫으며 상태를 비운다.
 */
export interface CredentialForm
{
    readonly type: CredentialType;
    readonly name: string;
    readonly serverUrl: string;
    readonly token: string;
    readonly envName: string;
    readonly value: string;
    readonly mode: "limited" | "unrestricted";
    readonly hosts: string;
    readonly headers: boolean;
    readonly body: boolean;
    readonly acknowledged: boolean;
}

export const blankForm = (type: CredentialType = "mcp_oauth"): CredentialForm => ({
    type, name: "", serverUrl: "", token: "", envName: "", value: "", mode: "limited", hosts: "", headers: true, body: false, acknowledged: false,
});

export const toDraft = (form: CredentialForm): CredentialDraft =>
{
    const name = form.name.trim() === "" ? {} : { name: form.name.trim() };

    if (form.type === "mcp_oauth")
    {
        return { type: "mcp_oauth", ...name, serverUrl: form.serverUrl.trim() };
    }

    if (form.type === "bearer")
    {
        return { type: "bearer", ...name, serverUrl: form.serverUrl.trim(), token: form.token };
    }

    return {
        type: "env_var",
        ...name,
        envName: form.envName.trim(),
        value: form.value,
        networking: form.mode === "limited" ? { type: "limited", allowedHosts: parseHosts(form.hosts) } : { type: "unrestricted" },
        injection: { headers: form.headers, body: form.body },
        acknowledged: form.acknowledged,
    };
};

/** 보낼 수 있는 상태인가. 서버가 다시 검사하지만 빈 칸으로 보내지 않게 단추를 막는다 */
export const ready = (form: CredentialForm): boolean =>
{
    if (form.type === "mcp_oauth")
    {
        return form.serverUrl.trim() !== "";
    }

    if (form.type === "bearer")
    {
        return form.serverUrl.trim() !== "" && form.token.trim() !== "";
    }

    return form.envName.trim() !== "" && form.value !== "" && form.acknowledged;
};
