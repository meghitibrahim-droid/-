import type { Student } from '../types/school';

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64url.length + 3) % 4);
  const binary = atob(padded);
  const buf = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomChallenge(): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(32);
  const arr = new Uint8Array(buf);
  crypto.getRandomValues(arr);
  return arr;
}

function utf8ToUint8Array(str: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(str);
  const buf = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buf);
  view.set(encoded);
  return view;
}

export interface BiometricSupportStatus {
  webAuthnSupported: boolean;
  platformAuthenticatorAvailable: boolean;
  webSerialSupported: boolean;
}

export async function checkBiometricSupport(): Promise<BiometricSupportStatus> {
  const webAuthnSupported =
    typeof window !== 'undefined' &&
    'PublicKeyCredential' in window &&
    Boolean(navigator.credentials);

  let platformAuthenticatorAvailable = false;
  if (webAuthnSupported && typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
    try {
      platformAuthenticatorAvailable =
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch {
      platformAuthenticatorAvailable = false;
    }
  }

  const webSerialSupported =
    typeof navigator !== 'undefined' &&
    'serial' in navigator;

  return {
    webAuthnSupported,
    platformAuthenticatorAvailable,
    webSerialSupported,
  };
}

function mapWebAuthnError(err: unknown): Error {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError') {
      return new Error('تم إلغاء قراءة البصمة أو انتهت مهلة المسح.');
    }
    if (err.name === 'InvalidStateError') {
      return new Error('هذه البصمة مسجلة مسبقاً على هذا الجهاز.');
    }
    if (err.name === 'SecurityError') {
      return new Error('يتطلب قارئ البصمة تشغيلاً آمناً (HTTPS) أو فتح التطبيق خارج الإطار المضمن.');
    }
    if (err.name === 'NotSupportedError') {
      return new Error('المتصفح أو الجهاز الحالي لا يدعم مستشعر WebAuthn لهذه العملية.');
    }
  }
  return err instanceof Error ? err : new Error('تعذر إتمام التحقق بالبصمة.');
}

export async function enrollStudentWebAuthnFingerprint(
  student: Student,
  attachment: 'platform' | 'cross-platform' | 'any' = 'any',
): Promise<string> {
  if (typeof window === 'undefined' || !('PublicKeyCredential' in window) || !navigator.credentials) {
    throw new Error('هذا المتصفح لا يدعم واجهة البصمة (WebAuthn).');
  }

  const authenticatorSelection: AuthenticatorSelectionCriteria = {
    userVerification: 'required',
    residentKey: 'preferred',
    ...(attachment !== 'any' ? { authenticatorAttachment: attachment } : {}),
  };

  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: randomChallenge(),
        rp: {
          name: 'متوسطة بوخبزة المشري',
          id: window.location.hostname,
        },
        user: {
          id: utf8ToUint8Array(student.id),
          name: student.nationalId || student.barcode,
          displayName: `${student.fullName} (${student.className})`,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection,
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      throw new Error('لم يتم استلام معرف البصمة من المستشعر.');
    }

    return bufferToBase64Url(credential.rawId);
  } catch (err) {
    throw mapWebAuthnError(err);
  }
}

export async function verifyStudentWebAuthnFingerprint(
  enrolledStudents: Student[],
  targetStudent?: Student,
): Promise<Student> {
  if (typeof window === 'undefined' || !('PublicKeyCredential' in window) || !navigator.credentials) {
    throw new Error('هذا المتصفح لا يدعم التحقق بالبصمة (WebAuthn).');
  }

  const allowCredentials: PublicKeyCredentialDescriptor[] = [];
  if (targetStudent) {
    if (!targetStudent.biometricCredentialId) {
      throw new Error(`التلميذ ${targetStudent.fullName} لا يملك بصمة (WebAuthn) مسجلة بعد.`);
    }
    allowCredentials.push({
      id: base64UrlToUint8Array(targetStudent.biometricCredentialId),
      type: 'public-key',
    });
  } else {
    for (const s of enrolledStudents) {
      if (s.biometricCredentialId) {
        allowCredentials.push({
          id: base64UrlToUint8Array(s.biometricCredentialId),
          type: 'public-key',
        });
      }
      if (allowCredentials.length >= 64) break;
    }
  }

  try {
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: randomChallenge(),
        rpId: window.location.hostname,
        userVerification: 'required',
        ...(allowCredentials.length > 0 ? { allowCredentials } : {}),
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      throw new Error('لم يتم التعرف على البصمة.');
    }

    const returnedCredId = bufferToBase64Url(assertion.rawId);
    const byCred = enrolledStudents.find((s) => s.biometricCredentialId === returnedCredId);
    if (byCred) {
      return byCred;
    }

    const resp = assertion.response as AuthenticatorAssertionResponse;
    if (resp.userHandle && resp.userHandle.byteLength > 0) {
      const decodedStudentId = new TextDecoder().decode(resp.userHandle);
      const byHandle = enrolledStudents.find((s) => s.id === decodedStudentId);
      if (byHandle) {
        return byHandle;
      }
    }

    if (targetStudent) {
      return targetStudent;
    }

    throw new Error('تمت قراءة البصمة لكنها غير مرتبطة بأي تلميذ مسجل في القائمة.');
  } catch (err) {
    throw mapWebAuthnError(err);
  }
}

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}

interface NavigatorWithSerial {
  serial?: {
    requestPort: () => Promise<SerialPortLike>;
  };
}

export async function connectSerialFingerprintReader(
  onLine: (line: string) => void,
  onStatusChange?: (connected: boolean, message?: string) => void,
  baudRate = 9600,
): Promise<() => Promise<void>> {
  const nav = navigator as unknown as NavigatorWithSerial;
  if (!nav.serial) {
    throw new Error('متصفحك لا يدعم Web Serial API (متوفر في Chrome / Edge على الكمبيوتر أو أندرويد OTG).');
  }

  const port = await nav.serial.requestPort();
  await port.open({ baudRate });
  onStatusChange?.(true, 'قارئ البصمة التسلسلي متصل وجاهز لاستقبال البصمات.');

  let active = true;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

  const readLoop = async () => {
    if (!port.readable) return;
    reader = port.readable.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (active) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split(/[\r\n]+/);
          buffer = parts.pop() || '';
          for (const part of parts) {
            const clean = part.trim();
            if (clean) {
              onLine(clean);
            }
          }
        }
      }
    } catch (err) {
      if (active) {
        onStatusChange?.(
          false,
          err instanceof Error ? err.message : 'انقطع الاتصال بقارئ البصمة التسلسلي.',
        );
      }
    } finally {
      reader?.releaseLock();
      reader = null;
    }
  };

  void readLoop();

  return async () => {
    active = false;
    try {
      await reader?.cancel();
    } catch {
      // Ignore cancel errors
    }
    try {
      await port.close();
    } catch {
      // Ignore close errors
    }
    onStatusChange?.(false, 'تم فصل قارئ البصمة.');
  };
}
