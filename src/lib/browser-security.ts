import type {
  PasswordHasher,
  SessionTokenProvider,
} from "@/shared/service";
import { ServiceError } from "@/shared/errors";

const PASSWORD_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function hexToBytes(value: string): Uint8Array {
  if (value.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(value)) {
    throw new ServiceError(
      500,
      "REQUEST_FAILED",
      "The demo database contains invalid credentials.",
    );
  }
  return Uint8Array.from(
    value.match(/.{2}/g) ?? [],
    (byte) => Number.parseInt(byte, 16),
  );
}

async function derivePassword(
  cryptoProvider: Crypto,
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<string> {
  const key = await cryptoProvider.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await cryptoProvider.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: salt.slice().buffer as ArrayBuffer,
      iterations,
    },
    key,
    256,
  );
  return bytesToHex(new Uint8Array(bits));
}

function verifiersMatch(actual: string, expected: string): boolean {
  if (actual.length !== expected.length) {
    return false;
  }
  let mismatch = 0;
  for (let index = 0; index < actual.length; index++) {
    mismatch |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return mismatch === 0;
}

export function createBrowserSecurity(cryptoProvider: Crypto): {
  passwordHasher: PasswordHasher;
  tokenProvider: SessionTokenProvider;
} {
  return {
    passwordHasher: {
      async hash(password) {
        const salt = cryptoProvider.getRandomValues(new Uint8Array(16));
        const verifier = await derivePassword(
          cryptoProvider,
          password,
          salt,
          PASSWORD_ITERATIONS,
        );
        return `pbkdf2$${PASSWORD_ITERATIONS}$${bytesToHex(salt)}$${verifier}`;
      },
      async verify(password, encoded) {
        const [algorithm, iterationsValue, saltValue, expected] =
          encoded.split("$");
        const iterations = Number(iterationsValue);
        if (
          algorithm !== "pbkdf2" ||
          !Number.isSafeInteger(iterations) ||
          iterations <= 0 ||
          !saltValue ||
          !expected
        ) {
          return false;
        }
        const actual = await derivePassword(
          cryptoProvider,
          password,
          hexToBytes(saltValue),
          iterations,
        );
        return verifiersMatch(actual, expected);
      },
    },
    tokenProvider: {
      generate() {
        return bytesToHex(
          cryptoProvider.getRandomValues(new Uint8Array(32)),
        );
      },
      digest: (token) => token,
    },
  };
}

