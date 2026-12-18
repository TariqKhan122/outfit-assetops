import { argon2, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const argon = promisify(argon2);
const PROFILE = "argon2id-v1";
const TAG_LENGTH = 32;
const dummySalt = Buffer.alloc(16);
const dummyKey = Buffer.alloc(TAG_LENGTH);

function derive(password: string, salt: Buffer) {
  return argon("argon2id", {
    message: Buffer.from(password, "utf8"),
    nonce: salt,
    parallelism: 1,
    memory: 65536,
    passes: 3,
    tagLength: TAG_LENGTH,
  });
}

export function newToken() {
  return randomBytes(32).toString("base64url");
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return [PROFILE, salt.toString("hex"), key.toString("hex")].join(":");
}

export async function verifyPassword(
  password: string,
  stored: string | null | undefined,
) {
  const match = /^argon2id-v1:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(
    stored ?? "",
  );
  const salt = match ? Buffer.from(match[1], "hex") : dummySalt;
  const expected = match ? Buffer.from(match[2], "hex") : dummyKey;
  const matches = timingSafeEqual(await derive(password, salt), expected);
  return Boolean(match && matches);
}
