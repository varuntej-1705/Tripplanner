"use server";

import crypto from "node:crypto";
import { headers } from "next/headers";
import type { JoinByCodeResult } from "@/lib/data/types";
import { normalizeJoinCode } from "@/lib/join-code";
import { createSupabaseServerClient, isSupabaseConfigured } from "@/lib/supabase/server";

export async function requestJoinByCodeAction(
  rawCode: string,
): Promise<{ ok: true; data: JoinByCodeResult } | { ok: false; message: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Supabase isn’t configured yet." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData.user) {
      return { ok: false, message: "Sign in to join a trip." };
    }

    const headerList = await headers();
    const forwarded = headerList.get("x-forwarded-for")?.split(",")[0]?.trim();
    const realIp = headerList.get("x-real-ip")?.trim();
    const ip = forwarded || realIp || "";
    const ipHash = ip ? crypto.createHash("sha256").update(ip).digest("hex").slice(0, 32) : null;

    const code = normalizeJoinCode(rawCode);
    const { data, error } = await supabase.rpc("request_join_by_code", {
      p_code: code,
      p_ip_hash: ipHash,
    });

    if (error || !data) {
      return { ok: false, message: error?.message || "Invalid or disabled join code." };
    }

    return { ok: true, data: data as JoinByCodeResult };
  } catch (err) {
    console.error("requestJoinByCodeAction error:", err instanceof Error ? err.message : "unknown error");
    return { ok: false, message: "Couldn’t verify that code right now. Please try again." };
  }
}
