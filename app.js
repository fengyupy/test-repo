import {
  normalizeAccount,
  readRememberedAccount,
  saveRememberedAccount,
  validateCredentials,
} from "./login.js";

const form = document.querySelector("#login-form");
const accountInput = document.querySelector("#account");
const passwordInput = document.querySelector("#password");
const rememberInput = document.querySelector("#remember-account");
const passwordToggle = document.querySelector("#password-toggle");
const loginButton = document.querySelector("#login-button");
const formStatus = document.querySelector("#form-status");
const toast = document.querySelector("#toast");
let toastTimer;
let isSubmitting = false;

function setFieldError(fieldName, message = "") {
  const input = document.querySelector(`#${fieldName}`);
  const shell = document.querySelector(`#${fieldName}-shell`);
  const error = document.querySelector(`#${fieldName}-error`);

  shell.classList.toggle("has-error", Boolean(message));
  input.setAttribute("aria-invalid", String(Boolean(message)));
  error.textContent = message;
}

function clearFieldError(event) {
  setFieldError(event.target.id);
  formStatus.textContent = "";
  formStatus.classList.remove("is-error");
}

function showToast(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add("is-visible");
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 2800);
}

function setSubmitting(submitting) {
  isSubmitting = submitting;
  loginButton.disabled = submitting;
  loginButton.classList.toggle("is-loading", submitting);
  loginButton.setAttribute("aria-busy", String(submitting));
  accountInput.readOnly = submitting;
  passwordInput.readOnly = submitting;
}

passwordToggle.addEventListener("click", () => {
  const shouldShow = passwordInput.type === "password";
  passwordInput.type = shouldShow ? "text" : "password";
  passwordToggle.setAttribute("aria-pressed", String(shouldShow));
  passwordToggle.setAttribute("aria-label", shouldShow ? "隐藏密码" : "显示密码");
  passwordInput.focus({ preventScroll: true });
});

accountInput.addEventListener("input", clearFieldError);
passwordInput.addEventListener("input", clearFieldError);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (isSubmitting) return;

  const account = normalizeAccount(accountInput.value);
  const errors = validateCredentials(account, passwordInput.value);
  setFieldError("account", errors.account);
  setFieldError("password", errors.password);
  formStatus.textContent = "";
  formStatus.classList.remove("is-error");

  if (Object.keys(errors).length > 0) {
    const firstInvalidField = errors.account ? accountInput : passwordInput;
    firstInvalidField.focus();
    return;
  }

  saveRememberedAccount(window.localStorage, account, rememberInput.checked);
  setSubmitting(true);

  // 本仓库仅包含界面演示；此处模拟提交状态，不发起真实认证请求。
  window.setTimeout(() => {
    setSubmitting(false);
    formStatus.textContent = "验证通过，欢迎回来，指挥官。";
    passwordInput.value = "";
    passwordInput.type = "password";
    passwordToggle.setAttribute("aria-pressed", "false");
    passwordToggle.setAttribute("aria-label", "显示密码");
  }, 800);
});

document.querySelectorAll("[data-demo-action]").forEach((button) => {
  button.addEventListener("click", () => {
    showToast(`${button.dataset.demoAction}功能将在接入账号服务后开放`);
  });
});

const rememberedAccount = readRememberedAccount(window.localStorage);
if (rememberedAccount) {
  accountInput.value = rememberedAccount;
  rememberInput.checked = true;
}
