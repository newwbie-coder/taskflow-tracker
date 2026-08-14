import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Geolocation, type Position } from '@capacitor/geolocation';

export function isNativePlatform() {
  return Capacitor.isNativePlatform();
}

export type CapturedPhoto = {
  blob: Blob;
  dataUrl: string;
  format: string;
};

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, data] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/**
 * Re-encode any picked image (HEIC/PNG/etc.) to JPEG via canvas.
 * face-verify only decodes JPEG, so this keeps the photo-picker fallback usable
 * on iOS where the camera roll can hand back HEIC/PNG.
 */
async function normalizeToJpeg(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/jpeg') return blob;
  try {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode failed'));
        el.src = url;
      });
      const size = Math.min(img.naturalWidth || 720, img.naturalHeight || 720, 1080);
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      const sx = Math.max(0, ((img.naturalWidth || size) - size) / 2);
      const sy = Math.max(0, ((img.naturalHeight || size) - size) / 2);
      ctx.drawImage(img, sx, sy, size, size, 0, 0, size, size);
      const jpeg = await new Promise<Blob | null>((res) =>
        canvas.toBlob((b) => res(b), 'image/jpeg', 0.85),
      );
      return jpeg || blob;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return blob;
  }
}

function isSecureMediaContext() {
  if (typeof window === 'undefined') return false;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export { isSecureMediaContext };

/** Ask for microphone permission immediately (browser prompt). */
export async function requestMicrophonePermission(): Promise<{ ok: boolean; message?: string }> {
  if (!isSecureMediaContext()) {
    return {
      ok: false,
      message:
        'Microphone needs HTTPS or localhost. On iPhone, open the site via a secure URL — LAN http:// IPs block the mic.',
    };
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, message: 'This browser does not support microphone access.' };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    stream.getTracks().forEach((t) => t.stop());
    return { ok: true };
  } catch (e: any) {
    const name = e?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return {
        ok: false,
        message: 'Microphone permission denied. Tap Allow, or enable Mic for Safari in iOS Settings.',
      };
    }
    if (name === 'NotFoundError') {
      return { ok: false, message: 'No microphone found on this device.' };
    }
    return { ok: false, message: e?.message || 'Microphone permission failed' };
  }
}

/** Ask for camera permission immediately (browser prompt). */
export async function requestCameraPermission(): Promise<{ ok: boolean; message?: string }> {
  if (isNativePlatform()) {
    try {
      const status = await Camera.requestPermissions({ permissions: ['camera'] });
      const granted = status.camera === 'granted';
      return granted
        ? { ok: true }
        : { ok: false, message: 'Camera permission denied. Enable it in phone Settings.' };
    } catch (e: any) {
      return { ok: false, message: e?.message || 'Could not request camera permission' };
    }
  }

  if (!isSecureMediaContext()) {
    return {
      ok: false,
      message:
        'Camera needs HTTPS or localhost. On iPhone, open http://localhost via a computer, or use the photo picker fallback.',
    };
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: false, message: 'This browser does not support live camera access.' };
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user' },
      audio: false,
    });
    stream.getTracks().forEach((t) => t.stop());
    return { ok: true };
  } catch (e: any) {
    const name = e?.name || '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      return { ok: false, message: 'Camera permission denied. Allow camera for this site and try again.' };
    }
    if (name === 'NotFoundError') {
      return { ok: false, message: 'No camera found on this device.' };
    }
    return { ok: false, message: e?.message || 'Camera permission failed' };
  }
}

function captureViaFileInput(): Promise<CapturedPhoto> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'user');
    input.style.display = 'none';
    document.body.appendChild(input);

    const cleanup = () => {
      input.remove();
    };

    input.onchange = async () => {
      try {
        const file = input.files?.[0];
        if (!file) {
          cleanup();
          reject(new Error('No photo selected'));
          return;
        }
        const dataUrl = await new Promise<string>((res, rej) => {
          const reader = new FileReader();
          reader.onload = () => res(String(reader.result));
          reader.onerror = () => rej(new Error('Could not read photo'));
          reader.readAsDataURL(file);
        });
        cleanup();
        const rawBlob = file.type ? file : dataUrlToBlob(dataUrl);
        const jpegBlob = await normalizeToJpeg(rawBlob);
        resolve({
          dataUrl,
          blob: jpegBlob,
          format: 'jpeg',
        });
      } catch (err) {
        cleanup();
        reject(err);
      }
    };

    // iOS may not fire cancel; give user a way forward
    input.oncancel = () => {
      cleanup();
      reject(new Error('Photo capture cancelled'));
    };

    input.click();
  });
}

async function captureViaGetUserMedia(): Promise<CapturedPhoto> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } },
    audio: false,
  });
  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.setAttribute('playsinline', 'true');
    video.muted = true;
    video.playsInline = true;
    await video.play();
    await new Promise((r) => setTimeout(r, 500));
    const canvas = document.createElement('canvas');
    const size = Math.min(video.videoWidth || 640, video.videoHeight || 640, 720);
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    const sx = Math.max(0, ((video.videoWidth || size) - size) / 2);
    const sy = Math.max(0, ((video.videoHeight || size) - size) / 2);
    ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { dataUrl, blob: dataUrlToBlob(dataUrl), format: 'jpeg' };
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

/** Capture a front-camera selfie (native / live camera / photo picker fallback). */
export async function captureSelfie(): Promise<CapturedPhoto> {
  if (isNativePlatform()) {
    const photo = await Camera.getPhoto({
      quality: 80,
      allowEditing: false,
      resultType: CameraResultType.DataUrl,
      source: CameraSource.Camera,
      correctOrientation: true,
      width: 720,
    });
    if (!photo.dataUrl) throw new Error('Camera returned no image');
    const format = photo.format || 'jpeg';
    return {
      dataUrl: photo.dataUrl,
      blob: dataUrlToBlob(photo.dataUrl),
      format,
    };
  }

  // Prefer live camera when allowed
  if (isSecureMediaContext() && navigator.mediaDevices?.getUserMedia) {
    try {
      return await captureViaGetUserMedia();
    } catch (e: any) {
      // Fall through to file picker — works better on iOS / blocked permissions
      console.warn('Live camera failed, falling back to photo picker', e?.message || e);
    }
  }

  try {
    return await captureViaFileInput();
  } catch (e: any) {
    if (!isSecureMediaContext()) {
      throw new Error(
        'Camera blocked on this address (needs HTTPS or localhost). Use photo picker if offered, or open http://localhost:8080 on this computer.'
      );
    }
    throw new Error(e?.message || 'Camera is not available on this device');
  }
}

export type GeoPoint = {
  lat: number;
  lng: number;
  accuracy: number | null;
};

export async function requestLocationPermission(): Promise<boolean> {
  try {
    if (isNativePlatform()) {
      const status = await Geolocation.requestPermissions();
      return status.location === 'granted' || status.coarseLocation === 'granted';
    }
    // Trigger browser prompt immediately
    const point = await getCurrentPosition();
    return !!point;
  } catch {
    return false;
  }
}

export async function getCurrentPosition(): Promise<GeoPoint | null> {
  try {
    let position: Position;
    if (isNativePlatform()) {
      position = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 15000,
      });
    } else {
      const webPos = await new Promise<GeolocationPosition>((resolve, reject) => {
        if (!navigator.geolocation) {
          reject(new Error('Geolocation unavailable'));
          return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 30_000,
        });
      });
      position = {
        timestamp: webPos.timestamp,
        coords: {
          latitude: webPos.coords.latitude,
          longitude: webPos.coords.longitude,
          accuracy: webPos.coords.accuracy,
          altitude: webPos.coords.altitude,
          altitudeAccuracy: webPos.coords.altitudeAccuracy,
          heading: webPos.coords.heading,
          speed: webPos.coords.speed,
        },
      };
    }
    return {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy ?? null,
    };
  } catch {
    return null;
  }
}
