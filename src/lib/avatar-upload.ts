import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_RAW_BYTES = 5 * 1024 * 1024; // 5 MB before resizing
const AVATAR_SIZE = 256;

export function isValidAvatarUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value) return true;
  if (/^https?:\/\//i.test(value)) return true;
  if (/^data:image\/(jpeg|png|webp);base64,/i.test(value) && value.length <= 160_000) return true;
  return false;
}

/**
 * Center-crops and compresses any selected JPG/PNG/WebP image into a crisp
 * 256x256 JPEG blob + compact data URL (~15-30 KB).
 */
export async function resizeAvatarImage(file: File): Promise<{ blob: Blob; dataUrl: string }> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Please choose a JPG, PNG, or WebP image.");
  }
  if (file.size > MAX_RAW_BYTES) {
    throw new Error("That photo is larger than 5 MB. Please choose a smaller one.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Couldn’t read that image. Try another photo."));
      el.src = objectUrl;
    });

    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, Math.floor(((img.naturalWidth || img.width) - side) / 2));
    const sy = Math.max(0, Math.floor(((img.naturalHeight || img.height) - side) / 2));

    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Couldn’t process image in this browser.");

    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("Couldn’t compress photo."))),
        "image/jpeg",
        0.82,
      );
    });
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    return { blob, dataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Resizes and uploads a profile photo.
 * Uses Supabase Storage `avatars` bucket when available; falls back to the tiny
 * compressed JPEG data URL so uploads always work cleanly.
 */
export async function prepareProfileAvatar(
  file: File,
  mode: "sample" | "supabase",
): Promise<string> {
  const { blob, dataUrl } = await resizeAvatarImage(file);

  if (mode === "supabase" && isSupabaseConfigured() && typeof window !== "undefined") {
    try {
      const supabase = createSupabaseBrowserClient();
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData.user?.id;
      if (uid) {
        const path = `${uid}/avatar.jpg`;
        const { error: uploadErr } = await supabase.storage
          .from("avatars")
          .upload(path, blob, { contentType: "image/jpeg", upsert: true });
        if (!uploadErr) {
          const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
          if (pub?.publicUrl) {
            return `${pub.publicUrl}?t=${Date.now()}`;
          }
        }
      }
    } catch {
      /* fall through to compact data URL */
    }
  }

  return dataUrl;
}
