import { PrismaClient } from "@prisma/client";
import { syncRolePermissions } from "../src/server/seed/foundation";
const db = new PrismaClient();
syncRolePermissions(db).then((r) => console.log("Role permissions synced", r)).finally(() => db.$disconnect());
