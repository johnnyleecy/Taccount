import { auth } from "@/auth";
import { prisma } from "@/server/db";
import { headers } from "next/headers";
import { getClientIpFromHeaders } from "@/server/security";

export async function createContext() {
  const session = await auth();
  const h = await headers();
  return {
    session,
    prisma,
    ip: getClientIpFromHeaders(h),
  };
}

export type Context = Awaited<ReturnType<typeof createContext>>;
