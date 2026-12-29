import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

@Injectable()
export class PasswordService {
  validate(password: string): void {
    if (password.length < 12 || password.length > 128) {
      throw new Error('密码长度应为 12～128 个字符');
    }
  }

  hash(password: string): Promise<string> {
    this.validate(password);
    return argon2.hash(password, { type: argon2.argon2id });
  }

  verify(hash: string, password: string): Promise<boolean> {
    return argon2.verify(hash, password).catch(() => false);
  }
}
