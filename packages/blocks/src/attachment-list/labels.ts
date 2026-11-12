import type { AttachmentListLabels } from "./types";

export const ATTACHMENT_LIST_LABELS: AttachmentListLabels = {
    count: (count) => `첨부 ${count}건`,
    downloadAll: "모두 다운로드",
    download: (name) => `${name} 다운로드`,
    remove: (name) => `${name} 삭제`,
    empty: "첨부한 파일이 없어요",
};
