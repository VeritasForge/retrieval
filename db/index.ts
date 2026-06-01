import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export const db = drizzle(process.env.DATABASE_URL!, { schema });

// v10 F-002: tx-aware 헬퍼(seedDefaultsForUser, recordVerifyCodeMismatch 등)가
// db 또는 transaction(tx)을 둘 다 받을 수 있도록 타입 export.
// drizzle은 NodePgDatabase/NodePgTransaction 클래스만 export하므로 여기서 alias를 derive.
export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
