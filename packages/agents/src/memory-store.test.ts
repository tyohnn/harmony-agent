import { storeContract } from "./contract";
import { memoryStore } from "./memory-store";

storeContract("메모리", async () => memoryStore());
