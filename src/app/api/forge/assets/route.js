import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isLocalForgeRequest } from "@/lib/forge/local-only.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;
const MIME_EXTENSIONS = new Map([
  ["image/jpeg", { extension: "jpg", signature: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff }],
  ["image/png", { extension: "png", signature: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) }],
  ["image/webp", { extension: "webp", signature: (bytes) => bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" }],
  ["image/avif", { extension: "avif", signature: (bytes) => bytes.toString("ascii", 4, 12).startsWith("ftyp") && /avif|avis/.test(bytes.toString("ascii", 8, 16)) }]
]);

export async function POST(request) {
  if (!isLocalForgeRequest(request)) {
    return NextResponse.json({ ok: false, error: "Builder asset uploads are available only from the local FrontendForge development server." }, { status: 403 });
  }

  try {
    const form = await request.formData();
    const slug = String(form.get("slug") || "");
    const file = form.get("file");
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return NextResponse.json({ ok: false, error: "Enter a valid client project slug before uploading." }, { status: 400 });
    }
    if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
      return NextResponse.json({ ok: false, error: "Choose an image file to upload." }, { status: 400 });
    }

    const imageType = MIME_EXTENSIONS.get(file.type);
    if (!imageType) {
      return NextResponse.json({ ok: false, error: "Use JPG, PNG, WebP or AVIF images. SVG uploads are disabled for safety." }, { status: 415 });
    }
    if (file.size <= 0 || file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, error: "Image must be larger than 0 bytes and no more than 8 MB." }, { status: 413 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    if (!imageType.signature(bytes)) {
      return NextResponse.json({ ok: false, error: "The image content does not match its file type." }, { status: 415 });
    }

    const safeName = String(file.name || "image").replace(/\\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "image";
    const filename = `${safeName}-${randomUUID().slice(0, 8)}.${imageType.extension}`;
    const directory = path.join(process.cwd(), "public", "images", "forge-assets", slug);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, filename), bytes, { flag: "wx" });

    return NextResponse.json({ ok: true, path: `/images/forge-assets/${slug}/${filename}`, filename, size: bytes.length });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message || "Could not save the uploaded image." }, { status: 400 });
  }
}
