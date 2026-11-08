import type { ConfirmCopy } from "@/components/list/ResourceTable";

/** 확인 창의 글. Console 의 「Archive vault」 확인(README §20)을 우리 말로 옮겼다 */
export const archiveCopy = (name: string): ConfirmCopy => ({
    title: "금고를 보관할까요?",
    description: `"${name}" 금고를 보관하면 이 금고로 도는 세션은 자격 증명을 잃고, 새 세션에는 쓸 수 없어요.`,
    action: "보관하기",
});

export const deleteCopy = (name: string): ConfirmCopy => ({
    title: "금고를 지울까요?",
    description: `"${name}" 금고와 안의 자격 증명이 모두 지워져요. 되돌릴 수 없어요.`,
    action: "지우기",
});

export const archiveCredentialCopy = (name: string): ConfirmCopy => ({
    title: "자격 증명을 보관할까요?",
    description: `"${name}" 을 보관하면 에이전트가 더는 쓰지 못해요.`,
    action: "보관하기",
});

export const deleteCredentialCopy = (name: string): ConfirmCopy => ({
    title: "자격 증명을 지울까요?",
    description: `"${name}" 이 지워져요. 되돌릴 수 없어요.`,
    action: "지우기",
});
