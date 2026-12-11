import { getAuth } from "./authCache";
import * as server from "../server";
import { localDateString } from "./dateUtils";
import { usePhotoStatus, Status } from "../hooks/usePhotoStatus";

export { isVideoFile, videoFileProblem, durationProblem, formatDuration } from "./videoFiles";

export function readVideoDuration(file: File): Promise<number | null> {
  return new Promise(resolve => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      video.removeAttribute("src");
      resolve(value);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(null);
    setTimeout(() => done(null), 10000);
    video.src = url;
  });
}

export function uploadUrl(url: string): string {
  return url.startsWith("/") ? window.location.origin + url : url;
}

function sendFile(
  file: Blob,
  upload: Pick<server.UploadInstructions, "method" | "url" | "headers">,
  onProgress: (fraction: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(upload.method, uploadUrl(upload.url));
    xhr.withCredentials = false;
    for (const [name, value] of Object.entries(upload.headers || {})) {
      xhr.setRequestHeader(name, value);
    }
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      let message = `The upload failed (${xhr.status}).`;
      try {
        message = JSON.parse(xhr.responseText)?.error?.message || message;
      } catch {}
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("The connection dropped during the upload."));
    xhr.onabort = xhr.onerror;
    xhr.send(file);
  });
}

async function complete(uploadId: number): Promise<server.Image> {
  let lastError = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 1000 * attempt));
    const [resp, err] = await server.CompleteVideoUpload({ uploadId });
    if (resp) return resp.image;
    lastError = err;
    if (err === server.ErrVideoUploadExpired || err === server.ErrVideoUploadNotFound) break;
  }
  throw new Error(lastError || "The upload could not be finished.");
}

// Hash the whole file in bounded chunks so a different video cannot resume
// into an upload that happens to have the same name and size.
async function resumeKey(file: File, familyId: number, people: number[]): Promise<string> {
  const auth = getAuth();
  if (!auth?.id || !globalThis.crypto?.subtle) return "";
  const chunkBytes = 16 * 1024 * 1024;
  const hashes = new Uint8Array(32 * (1 + Math.ceil(file.size / chunkBytes)));
  const scope = JSON.stringify([
    auth.id,
    familyId || auth.familyId,
    [...people].sort((a, b) => a - b),
    file.name,
  ]);
  try {
    hashes.set(
      new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(scope)))
    );
    for (let start = 0; start < file.size; start += chunkBytes) {
      const bytes = await file.slice(start, start + chunkBytes).arrayBuffer();
      const hash = await crypto.subtle.digest("SHA-256", bytes);
      hashes.set(new Uint8Array(hash), 32 * (1 + start / chunkBytes));
    }
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", hashes));
    return (
      "video-upload:" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("")
    );
  } catch {
    return "";
  }
}

function rememberedUpload(key: string): number {
  if (!key) return 0;
  try {
    const id = Number(localStorage.getItem(key));
    return Number.isSafeInteger(id) && id > 0 ? id : 0;
  } catch {
    return 0;
  }
}

function rememberUpload(key: string, uploadId: number) {
  if (!key) return;
  try {
    if (uploadId) localStorage.setItem(key, String(uploadId));
    else localStorage.removeItem(key);
  } catch {
    // The upload still works when the browser disables storage.
  }
}

async function sendMissingParts(
  file: File,
  plan: server.ResumeVideoUploadResponse,
  onProgress: (fraction: number) => void
) {
  let uploaded = file.size;
  for (const part of plan.missing) {
    const start = (part.number - 1) * plan.partBytes;
    uploaded -= Math.min(plan.partBytes, file.size - start);
  }
  onProgress(uploaded / file.size);
  for (const part of plan.missing) {
    const start = (part.number - 1) * plan.partBytes;
    const blob = file.slice(start, start + plan.partBytes);
    for (let attempt = 0; ; attempt++) {
      try {
        await sendFile(blob, { method: "PUT", url: part.url, headers: {} }, fraction =>
          onProgress((uploaded + blob.size * fraction) / file.size)
        );
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        onProgress(uploaded / file.size);
        await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    uploaded += blob.size;
    onProgress(uploaded / file.size);
  }
}

function uploadFinished(image: server.Image): server.Image {
  if (image.status === Status.Processing) usePhotoStatus().startMonitoring(image.id, image.status);
  return image;
}

export async function uploadVideo(
  file: File,
  personIds: number[],
  familyId: number | undefined,
  onProgress: (fraction: number) => void,
  multipartThreshold?: number
): Promise<server.Image> {
  const preferMultipart = !!multipartThreshold && file.size > multipartThreshold;
  const key = preferMultipart ? await resumeKey(file, familyId ?? 0, personIds) : "";
  let uploadId = rememberedUpload(key);
  let plan: server.ResumeVideoUploadResponse | null = null;
  if (uploadId) {
    const [resumed, error] = await server.ResumeVideoUpload({ uploadId });
    if (error === server.ErrVideoUploadExpired || error === server.ErrVideoUploadNotFound) {
      rememberUpload(key, 0);
      uploadId = 0;
    } else if (!resumed) {
      throw new Error(error || "The upload could not be resumed.");
    } else {
      plan = resumed;
    }
  }

  if (!plan) {
    const [begun, beginErr] = await server.BeginVideoUpload({
      familyId: familyId ?? 0,
      personIds,
      filename: file.name,
      contentType: file.type,
      size: file.size,
      title: "",
      description: "",
      fallbackDate: localDateString(new Date()),
      preferMultipart,
    });
    if (!begun) throw new Error(beginErr || "The upload could not be started.");
    uploadId = begun.uploadId;
    if (!begun.multipart) {
      try {
        await sendFile(file, begun.upload, onProgress);
      } catch (error) {
        void server.CancelVideoUpload({ uploadId });
        throw error;
      }
      return uploadFinished(await complete(uploadId));
    }
    rememberUpload(key, uploadId);
    const [resumed, error] = await server.ResumeVideoUpload({ uploadId });
    if (!resumed) throw new Error(error || "The upload could not be started.");
    plan = resumed;
  }

  try {
    await sendMissingParts(file, plan, onProgress);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The upload failed.";
    throw new Error(key ? message + " Try again with the same file to resume." : message);
  }
  const image = await complete(uploadId);
  rememberUpload(key, 0);
  return uploadFinished(image);
}
