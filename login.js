export const MIN_PASSWORD_LENGTH = 6;

export function normalizeAccount(account) {
  return typeof account === "string" ? account.trim() : "";
}

export function validateCredentials(account, password) {
  const errors = {};

  if (!normalizeAccount(account)) {
    errors.account = "请输入账号或邮箱";
  }

  if (typeof password !== "string" || password.length === 0) {
    errors.password = "请输入密码";
  } else if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `密码至少需要 ${MIN_PASSWORD_LENGTH} 个字符`;
  }

  return errors;
}

export function readRememberedAccount(storage) {
  try {
    return storage.getItem("aetherfall.rememberedAccount") || "";
  } catch {
    return "";
  }
}

export function saveRememberedAccount(storage, account, shouldRemember) {
  try {
    if (shouldRemember) {
      storage.setItem("aetherfall.rememberedAccount", normalizeAccount(account));
    } else {
      storage.removeItem("aetherfall.rememberedAccount");
    }
    return true;
  } catch {
    return false;
  }
}
