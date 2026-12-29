import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_PASSWORD_LENGTH,
  normalizeAccount,
  readRememberedAccount,
  saveRememberedAccount,
  validateCredentials,
} from "../login.js";

test("normalizeAccount trims surrounding whitespace", () => {
  assert.equal(normalizeAccount("  commander@example.com  "), "commander@example.com");
  assert.equal(normalizeAccount(undefined), "");
});

test("validateCredentials requires both account and password", () => {
  assert.deepEqual(validateCredentials("   ", ""), {
    account: "请输入账号或邮箱",
    password: "请输入密码",
  });
});

test("validateCredentials rejects a short password", () => {
  assert.deepEqual(validateCredentials("commander", "12345"), {
    password: `密码至少需要 ${MIN_PASSWORD_LENGTH} 个字符`,
  });
});

test("validateCredentials accepts a non-empty account and valid password", () => {
  assert.deepEqual(validateCredentials(" commander ", "123456"), {});
});

test("remembered account can be saved and removed", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };

  assert.equal(saveRememberedAccount(storage, "  commander  ", true), true);
  assert.equal(readRememberedAccount(storage), "commander");
  assert.equal(saveRememberedAccount(storage, "commander", false), true);
  assert.equal(readRememberedAccount(storage), "");
});

test("storage failures do not break login interactions", () => {
  const storage = {
    getItem() {
      throw new Error("storage unavailable");
    },
    setItem() {
      throw new Error("storage unavailable");
    },
    removeItem() {
      throw new Error("storage unavailable");
    },
  };

  assert.equal(readRememberedAccount(storage), "");
  assert.equal(saveRememberedAccount(storage, "commander", true), false);
});
