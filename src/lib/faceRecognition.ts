import * as faceapi from '@vladmandic/face-api';
import { FIELD_LIMITS, type Student } from '../types/school';

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedFaceResult {
  descriptor: Float32Array;
  box: FaceBox;
  score: number;
}

export interface EnrolledFaceEntry {
  student: Student;
  descriptor: Float32Array;
}

export interface FaceMatchResult {
  student: Student;
  distance: number;
  confidencePct: number;
}

let modelsLoadPromise: Promise<void> | null = null;
let modelsLoaded = false;

export function areFaceModelsLoaded(): boolean {
  return modelsLoaded;
}

export async function loadFaceModels(): Promise<void> {
  if (modelsLoaded) return;
  if (!modelsLoadPromise) {
    modelsLoadPromise = (async () => {
      const tfRef = (faceapi as unknown as { tf?: { ready?: () => Promise<void> } }).tf;
      if (tfRef?.ready) {
        await tfRef.ready();
      }
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
        faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
        faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
      ]);
      modelsLoaded = true;
    })().catch((err) => {
      modelsLoadPromise = null;
      throw err;
    });
  }
  return modelsLoadPromise;
}

export function serializeFaceDescriptor(descriptor: Float32Array): string {
  const rounded = Array.from(descriptor).map((val) => {
    const clean = Number.isFinite(val) ? val : 0;
    // Strip trailing zeroes cleanly while always preserving digit format matching Firestore rule
    return clean.toFixed(5);
  });
  return rounded.join(',');
}

export function parseFaceDescriptor(raw: string | undefined | null): Float32Array | null {
  if (!raw || !raw.trim()) return null;
  const parts = raw.split(',');
  if (parts.length !== 128) return null;
  const arr = new Float32Array(128);
  for (let i = 0; i < 128; i += 1) {
    const num = Number.parseFloat(parts[i]);
    if (!Number.isFinite(num)) return null;
    arr[i] = num;
  }
  return arr;
}

export function buildEnrolledFaceIndex(students: Student[]): EnrolledFaceEntry[] {
  const entries: EnrolledFaceEntry[] = [];
  for (const student of students) {
    const descriptor = parseFaceDescriptor(student.faceDescriptor);
    if (descriptor) {
      entries.push({ student, descriptor });
    }
  }
  return entries;
}

export async function detectSingleFaceFeature(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  inputSize = 320,
): Promise<DetectedFaceResult | null> {
  await loadFaceModels();
  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize,
    scoreThreshold: 0.45,
  });
  const result = await faceapi
    .detectSingleFace(input, options)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!result) return null;
  const { box, score } = result.detection;
  return {
    descriptor: result.descriptor,
    box: {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    },
    score,
  };
}

export async function detectAllFaceFeatures(
  input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  inputSize = 320,
): Promise<DetectedFaceResult[]> {
  await loadFaceModels();
  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize,
    scoreThreshold: 0.45,
  });
  const results = await faceapi
    .detectAllFaces(input, options)
    .withFaceLandmarks()
    .withFaceDescriptors();

  return results.map((r) => ({
    descriptor: r.descriptor,
    box: {
      x: r.detection.box.x,
      y: r.detection.box.y,
      width: r.detection.box.width,
      height: r.detection.box.height,
    },
    score: r.detection.score,
  }));
}

export async function extractFaceDescriptorFromImageUrl(
  imageUrl: string,
): Promise<DetectedFaceResult | null> {
  await loadFaceModels();
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('تعذر تحميل صورة التلميذ لاستخراج الملامح.'));
    el.src = imageUrl;
  });

  // Try smaller input size for 160x160 thumbnails as well as full photos
  const detected =
    (await detectSingleFaceFeature(img, 224)) ||
    (await detectSingleFaceFeature(img, 160));
  return detected;
}

export function captureVideoFaceThumbnail(
  video: HTMLVideoElement,
  faceBox?: FaceBox | null,
): string {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const TARGET = 160;
  const canvas = document.createElement('canvas');
  canvas.width = TARGET;
  canvas.height = TARGET;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('المتصفح لا يدعم التقاط الصورة.');
  }

  let sx = 0;
  let sy = 0;
  let side = Math.min(vw, vh);

  if (faceBox && faceBox.width > 20 && faceBox.height > 20) {
    const pad = Math.max(faceBox.width, faceBox.height) * 0.45;
    side = Math.min(Math.min(vw, vh), Math.max(faceBox.width, faceBox.height) + pad * 2);
    const cx = faceBox.x + faceBox.width / 2;
    const cy = faceBox.y + faceBox.height / 2;
    sx = Math.max(0, Math.min(vw - side, cx - side / 2));
    sy = Math.max(0, Math.min(vh - side, cy - side / 2));
  } else {
    sx = Math.max(0, Math.floor((vw - side) / 2));
    sy = Math.max(0, Math.floor((vh - side) / 2));
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, TARGET, TARGET);
  ctx.drawImage(video, sx, sy, side, side, 0, 0, TARGET, TARGET);

  let quality = 0.8;
  let out = canvas.toDataURL('image/jpeg', quality);
  while (out.length > FIELD_LIMITS.PHOTO_MAX && quality > 0.3) {
    quality -= 0.12;
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}

export function findBestMatchingStudent(
  probe: Float32Array,
  enrolled: EnrolledFaceEntry[],
  maxDistance = 0.5,
): FaceMatchResult | null {
  if (enrolled.length === 0) return null;
  let best: EnrolledFaceEntry | null = null;
  let bestDist = Number.POSITIVE_INFINITY;

  for (const entry of enrolled) {
    const dist = faceapi.euclideanDistance(probe, entry.descriptor);
    if (dist < bestDist) {
      bestDist = dist;
      best = entry;
    }
  }

  if (!best || bestDist > maxDistance) return null;
  // Convert Euclidean distance (0.0 exact .. 0.6 threshold) to intuitive confidence %
  const confidencePct = Math.max(
    55,
    Math.min(99, Math.round((1 - bestDist / 0.85) * 100)),
  );
  return {
    student: best.student,
    distance: bestDist,
    confidencePct,
  };
}
