import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { VersionFormPage } from './VersionFormPage';

const application = {
  id: '11111111-1111-4111-8111-111111111111',
  appKey: 'order',
  name: '订单服务',
  description: null,
  archivedAt: null,
  versionCount: 0,
  owners: [],
  lockVersion: 1,
  currentRole: 'owner',
};
const owner = {
  id: '22222222-2222-4222-8222-222222222222',
  username: 'owner',
  displayName: '版本负责人',
};

function renderForm() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/versions/new']}>
        <Routes>
          <Route path="/versions/new" element={<VersionFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function response(status: number, body: unknown) {
  return { status, ok: status >= 200 && status < 300, json: async () => body } as Response;
}

async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('option', { name: '订单服务' });
  await user.selectOptions(screen.getByLabelText(/所属应用/), application.id);
  await user.type(screen.getByLabelText(/版本号/), ' 1.0.0 ');
  await screen.findByRole('option', { name: '版本负责人（owner）' });
  await user.selectOptions(screen.getByLabelText(/版本负责人/), owner.id);
  await user.type(screen.getByLabelText(/变更说明/), '修复订单重复提交问题');
}

describe('VersionFormPage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = String(input);
        if (path.includes('/applications'))
          return response(200, { items: [application], page: 1, pageSize: 100, total: 1 });
        if (path.includes('/users/options')) return response(200, [owner]);
        if (path === '/api/v1/versions' && init?.method === 'POST')
          return response(409, {
            code: 'VERSION_NUMBER_CONFLICT',
            message: '该应用下已存在相同版本号，请修改后重试。',
            fieldErrors: { versionNumber: '该应用下已存在相同版本号' },
          });
        throw new Error(`Unexpected request: ${init?.method || 'GET'} ${path}`);
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps all unsaved input after a duplicate version error', async () => {
    const user = userEvent.setup();
    renderForm();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: '创建版本' }));
    expect(await screen.findAllByText('该应用下已存在相同版本号，请修改后重试。')).not.toHaveLength(
      0,
    );
    expect(screen.getByLabelText(/版本号/)).toHaveValue(' 1.0.0 ');
    expect(screen.getByLabelText(/变更说明/)).toHaveValue('修复订单重复提交问题');
    expect(screen.getByLabelText(/所属应用/)).toHaveValue(application.id);
  });

  it('requires an actual date before submitting a published version', async () => {
    const user = userEvent.setup();
    renderForm();
    await fillRequired(user);
    await user.selectOptions(screen.getByLabelText(/版本状态/), 'published');
    await user.click(screen.getByRole('button', { name: '创建版本' }));
    expect(await screen.findByText('标记为已发布时，请填写实际发布日期。')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        vi.mocked(fetch).mock.calls.filter(([path]) => String(path) === '/api/v1/versions'),
      ).toHaveLength(0),
    );
    expect(screen.getByLabelText(/版本号/)).toHaveValue(' 1.0.0 ');
  });
});
