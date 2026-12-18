import assert from "node:assert/strict";
import { test } from "node:test";
import { readEnvironment } from "./environment";

test("defaults to a loopback bind with a dedicated API port", () => {
  assert.deepEqual(readEnvironment({}), { host: "127.0.0.1", port: 3001 });
});

test("accepts explicitly configured bind settings", () => {
  assert.deepEqual(readEnvironment({ API_HOST: "::1", API_PORT: "3101" }), {
    host: "::1",
    port: 3101,
  });
});

test("rejects invalid host and port settings", () => {
  assert.throws(
    () => readEnvironment({ API_HOST: "example.invalid" }),
    /API_HOST/,
  );
  for (const port of ["", "0", "65536", "1e3", "3001.5", "oops"]) {
    assert.throws(() => readEnvironment({ API_PORT: port }), /API_PORT/);
  }
});
