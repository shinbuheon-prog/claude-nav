import { PrismaClient } from "@prisma/client";

// v0: 단일 프로세스. 개발 서버 HMR에서 커넥션이 늘지 않도록 global에 보관한다.
const g = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  g.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") g.prisma = prisma;
