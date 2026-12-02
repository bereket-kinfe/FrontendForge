"use client";

import { useState } from "react";

const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp,image/avif";

export default function BuilderAssetUpload({ slug, value = "", multiple = false, label = "Upload image", onUploaded }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function handleChange(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setError("Enter a valid project folder slug before uploading images.");
      return;
    }

    setUploading(true);
    setError("");
    setNotice("");
    const uploadedPaths = [];
    try {
      for (const file of files) {
        const body = new FormData();
        body.append("slug", slug);
        body.append("file", file);
        const response = await fetch("/api/forge/assets", { method: "POST", body });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || `Could not upload ${file.name}.`);
        uploadedPaths.push(data.path);
      }
      if (typeof onUploaded === "function") onUploaded(multiple ? uploadedPaths : uploadedPaths[0]);
      setNotice(uploadedPaths.length === 1 ? "Image uploaded to this client workspace." : `${uploadedPaths.length} images uploaded to this client workspace.`);
    } catch (uploadError) {
      setError(uploadError.message || "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="forge-builder-asset-upload">
      <label className="forge-builder-asset-upload-trigger">
        <input type="file" accept={ACCEPTED_IMAGES} multiple={multiple} disabled={uploading} aria-label={label} onChange={handleChange}/>
        <span>{uploading ? "Uploading…" : label}</span>
        <small>JPG, PNG, WebP or AVIF · up to 8 MB each</small>
      </label>
      {!multiple && value && (
        <div className="forge-builder-asset-preview">
          <img src={value} alt="Selected brand asset preview"/>
          <span title={value}>{value.split("/").pop()}</span>
        </div>
      )}
      {notice && <p className="forge-builder-asset-message" role="status">{notice}</p>}
      {error && <p className="forge-builder-asset-error" role="alert">{error}</p>}
    </div>
  );
}
