import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type {
  PasswordHasher,
  SessionTokenProvider,
} from "../shared/service.js";

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function deriveKey(
  password: string,
  salt: string,
  options = SCRYPT_OPTIONS,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, options, (error, key) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(key);
    });
  });
}

export const nodePasswordHasher: PasswordHasher = {
  async hash(password) {
    const salt = randomBytes(16).toString("base64url");
    const derivedKey = await deriveKey(password, salt);
    return [
      "scrypt",
      SCRYPT_OPTIONS.N,
      SCRYPT_OPTIONS.r,
      SCRYPT_OPTIONS.p,
      salt,
      derivedKey.toString("base64url"),
    ].join("$");
  },

  async verify(password, encoded) {
    const [algorithm, n, r, p, salt, expected] = encoded.split("$");
    if (algorithm !== "scrypt" || !n || !r || !p || !salt || !expected) {
      return false;
    }
    const expectedBuffer = Buffer.from(expected, "base64url");
    const actualBuffer = await deriveKey(password, salt, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: SCRYPT_OPTIONS.maxmem,
    });
    return (
      actualBuffer.length === expectedBuffer.length &&
      timingSafeEqual(actualBuffer, expectedBuffer)
    );
  },
};

export function createNodeTokenProvider(
  generate: () => string = () => randomBytes(32).toString("base64url"),
): SessionTokenProvider {
  return {
    generate,
    digest: (token) => createHash("sha256").update(token).digest("hex"),
  };
}

