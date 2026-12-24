import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

const COOKIE = "board_manager";
const HOURS = 12;
const sign = (text: string) => createHmac("sha256", process.env.BOARD_PASSCODE!).update(text).digest("hex");
const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sign(a)), Buffer.from(sign(b)));

export async function isManager() {
  if (!process.env.BOARD_PASSCODE) return false;
  const [expires, mac] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  return !!mac && Number(expires) > Date.now() && same(mac, sign(expires));
}

export async function signIn(passcode: string) {
  if (!process.env.BOARD_PASSCODE || !same(passcode, process.env.BOARD_PASSCODE)) return false;
  const expires = String(Date.now() + HOURS * 3_600_000);
  (await cookies()).set(COOKIE, `${expires}.${sign(expires)}`, {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", maxAge: HOURS * 3600, path: "/",
  });
  return true;
}

export const signOut = async () => void (await cookies()).delete(COOKIE);
