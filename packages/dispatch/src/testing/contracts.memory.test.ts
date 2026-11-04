import { envelopeLedgerContract } from "./contracts/ledger.ts";
import { envelopeLedgerMemoryLayer } from "./memory.ts";

// 계약이 같은 열쇠의 봉투는 하나라는 것(INV-DISPATCH-03)과 sending 일 때만 닫힌다는 것(INV-DISPATCH-02)을 두 구현에서 잰다
envelopeLedgerContract("memory", envelopeLedgerMemoryLayer);
