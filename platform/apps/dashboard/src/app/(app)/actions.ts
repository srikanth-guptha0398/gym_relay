"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_GYM } from "../../lib/cookies";
import { requireStaff } from "../../lib/server";

/** Shows a different one of the person's gyms. Only a gym they are actually staff of can be chosen; anything else is ignored. */
export async function switchGymAction(data: FormData): Promise<void> {
  const wanted = String(data.get("gymId") ?? "");
  const session = await requireStaff();
  if (session.gyms.some((g) => g.gymId === wanted)) {
    (await cookies()).set(COOKIE_GYM, wanted, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365, secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "1" });
  }
  redirect("/");
}
