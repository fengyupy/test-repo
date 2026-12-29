import { createInterface } from 'node:readline';
import pg from 'pg';
import argon2 from 'argon2';

const rl = createInterface({ input: process.stdin, output: process.stdout });
function ask(prompt: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const writable = rl as typeof rl & { _writeToOutput?: (value: string) => void };
    const original = writable._writeToOutput?.bind(rl);
    if (hidden && writable._writeToOutput)
      writable._writeToOutput = (value) => {
        if (value.includes(prompt)) process.stdout.write(prompt);
      };
    rl.question(prompt, (answer) => {
      if (hidden) process.stdout.write('\n');
      if (original) writable._writeToOutput = original;
      resolve(answer);
    });
  });
}

if (!process.stdin.isTTY) throw new Error('bootstrap-admin must run interactively in a TTY');
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required');
const username = (await ask('管理员用户名: ')).trim();
const displayName = (await ask('管理员姓名: ')).trim();
const password = await ask('管理员密码（至少 12 位，不显示输入）: ', true);
const confirmation = await ask('再次输入密码: ', true);
if (!username || username.length > 64 || !displayName.trim() || displayName.length > 120)
  throw new Error('用户名或姓名不合法');
if (password.length < 12 || password.length > 128 || password !== confirmation)
  throw new Error('密码不合法或两次输入不一致');
const client = new pg.Client({ connectionString });
try {
  await client.connect();
  await client.query('BEGIN');
  const existing = await client.query('SELECT count(*)::int AS count FROM users');
  if (existing.rows[0].count > 0) throw new Error('已有内部账户，请由平台管理员在账户页开通');
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const result = await client.query(
    `INSERT INTO users (username,display_name,password_hash,platform_role)
     VALUES ($1,$2,$3,'admin') RETURNING id`,
    [username, displayName.trim(), passwordHash],
  );
  await client.query(
    `INSERT INTO audit_events (scope,result,actor_user_id,object_type,object_id,action,request_id)
     VALUES ('business','success',$1,'user',$1,'bootstrap_admin',gen_random_uuid())`,
    [result.rows[0].id],
  );
  await client.query('COMMIT');
  console.log(`首个管理员 ${username} 已创建`);
} catch (error) {
  await client.query('ROLLBACK').catch(() => undefined);
  throw error;
} finally {
  rl.close();
  await client.end();
}
