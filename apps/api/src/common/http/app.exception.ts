import { HttpException } from '@nestjs/common';

export interface ErrorPayload {
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
}

export class AppException extends HttpException {
  constructor(
    public readonly statusCode: number,
    public readonly payload: ErrorPayload,
  ) {
    super(payload, statusCode);
  }

  static validation(
    fieldErrors: Record<string, string>,
    message = '请检查表单中的错误后重试。',
  ): AppException {
    return new AppException(422, { code: 'VALIDATION_FAILED', message, fieldErrors });
  }

  static forbidden(message = '你没有该应用的操作权限，请联系应用负责人。'): AppException {
    return new AppException(403, { code: 'FORBIDDEN', message });
  }

  static notFound(message = '请求的记录不存在。'): AppException {
    return new AppException(404, { code: 'NOT_FOUND', message });
  }

  static conflict(
    code: string,
    message: string,
    fieldErrors?: Record<string, string>,
  ): AppException {
    return new AppException(409, { code, message, ...(fieldErrors ? { fieldErrors } : {}) });
  }
}
