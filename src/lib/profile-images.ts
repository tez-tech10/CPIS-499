"use client";

import type { FirebaseApp } from "firebase/app";

export type UserProfileImageKind = "avatar" | "cover";
export type LocalImageKind = UserProfileImageKind | "post";

export const MAX_PROFILE_IMAGE_SIZE = 8 * 1024 * 1024;

const ACCEPTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

const MAX_DATA_URL_LENGTH: Record<LocalImageKind, number> = {
  avatar: 180_000,
  cover: 600_000,
  post: 700_000,
};

const INITIAL_MAX_SIDE: Record<LocalImageKind, number> = {
  avatar: 512,
  cover: 1400,
  post: 1400,
};

const MIN_MAX_SIDE: Record<LocalImageKind, number> = {
  avatar: 160,
  cover: 480,
  post: 520,
};

export function validateProfileImage(file: File) {
  if (!file) return "Please choose an image.";
  if (!ACCEPTED_MIME_TYPES.has(file.type)) return "Please choose a JPG, PNG, WEBP, or GIF image.";
  if (file.size > MAX_PROFILE_IMAGE_SIZE) {
    return "Please choose an image under 8 MB.";
  }
  return null;
}

function getImageScale(img: HTMLImageElement, maxSide: number) {
  return Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
}

function drawImageToCanvas(img: HTMLImageElement, maxSide: number) {
  const scale = getImageScale(img, maxSide);
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare image.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(img, 0, 0, width, height);
  return canvas;
}

async function loadImage(file: File) {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Could not read image."));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function createLocalImageDataUrl(
  kind: LocalImageKind,
  file: File,
  onProgress?: (progress: number) => void
) {
  const validation = validateProfileImage(file);
  if (validation) throw new Error(validation);

  onProgress?.(10);
  const image = await loadImage(file);
  const maxLength = MAX_DATA_URL_LENGTH[kind];
  const minSide = MIN_MAX_SIDE[kind];
  let maxSide = INITIAL_MAX_SIDE[kind];
  let quality = kind === "avatar" ? 0.86 : 0.82;

  for (let attempt = 0; attempt < 18; attempt += 1) {
    const canvas = drawImageToCanvas(image, maxSide);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);

    if (dataUrl.length <= maxLength) {
      onProgress?.(100);
      return dataUrl;
    }

    if (quality > 0.5) {
      quality = Math.max(0.5, quality - 0.08);
    } else if (maxSide > minSide) {
      maxSide = Math.max(minSide, Math.round(maxSide * 0.82));
      quality = kind === "avatar" ? 0.78 : 0.74;
    } else {
      break;
    }

    onProgress?.(Math.min(95, 15 + attempt * 5));
  }

  throw new Error("Image is too large to save locally. Please choose a smaller image.");
}

export async function uploadUserProfileImage(
  firebaseApp: FirebaseApp,
  userId: string,
  kind: UserProfileImageKind,
  file: File,
  timeoutMs = 0,
  onProgress?: (progress: number) => void
): Promise<string> {
  void firebaseApp;
  void timeoutMs;

  if (!userId?.trim()) {
    throw new Error("You must be signed in to save photos.");
  }

  return createLocalImageDataUrl(kind, file, onProgress);
}
