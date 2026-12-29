import { Injectable } from '@nestjs/common';

interface Attempt {
  count: number;
  resetAt: number;
}

@Injectable()
export class LoginRateLimiter {
  private readonly attempts = new Map<string, Attempt>();

  check(key: string, limit: number): boolean {
    const now = Date.now();
    const current = this.attempts.get(key);
    if (!current || current.resetAt <= now) {
      this.attempts.set(key, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    current.count += 1;
    return current.count <= limit;
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }
}
