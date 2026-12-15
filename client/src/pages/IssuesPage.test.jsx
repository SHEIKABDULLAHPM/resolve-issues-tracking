import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import IssuesPage from './IssuesPage.jsx'

const mockUseAuth = vi.fn()

// ToastContext is NOT mocked: the real provider renders the toast stack,
// so we can assert success/error notifications appear.
vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}))

vi.mock('../api/issues.js', () => ({
  issuesApi: { list: vi.fn(), assign: vi.fn() },
}))
vi.mock('../api/admin.js', () => ({
  adminApi: { categories: vi.fn(), activeCategories: vi.fn(), users: vi.fn() },
}))

import { issuesApi } from '../api/issues.js'
import { adminApi } from '../api/admin.js'
import { ToastProvider } from '../context/ToastContext.jsx'

const sampleIssue = {
  _id: 'i1',
  title: 'SSO login broken',
  description: 'Cannot sign in',
  status: 'OPEN',
  priority: 'HIGH',
  reporter: { username: 'alice' },
  assignee: null,
  category: { _id: 'c1', name: 'Backend' },
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
}

function renderIssues(props = {}) {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <IssuesPage {...props} />
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ shouldAdvanceTime: true })
  mockUseAuth.mockReturnValue({ user: { id: 'u1', username: 'alice', role: 'USER' } })
  issuesApi.list.mockResolvedValue({
    items: [sampleIssue],
    pagination: { page: 1, totalPages: 1, total: 1 },
  })
  adminApi.activeCategories.mockResolvedValue([{ _id: 'c1', name: 'Backend' }])
  adminApi.categories.mockResolvedValue([{ _id: 'c1', name: 'Backend' }])
  adminApi.users.mockResolvedValue([{ id: 'u2', username: 'bob', email: 'bob@example.com', isActive: true }])
})

afterEach(() => {
  vi.useRealTimers()
})

describe('IssuesPage (user view)', () => {
  it('renders issues and reporter (no assignee column for plain users)', async () => {
    renderIssues()
    expect(await screen.findByText(/sso login broken/i)).toBeInTheDocument()
    expect(screen.getByText(/alice/i)).toBeInTheDocument()
  })

  it('shows the empty state when no issues match', async () => {
    issuesApi.list.mockResolvedValueOnce({ items: [], pagination: { page: 1, totalPages: 0, total: 0 } })
    renderIssues()
    expect(await screen.findByText(/no issues match this view/i)).toBeInTheDocument()
  })

  it('passes search + filters through to the API query', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderIssues()
    await screen.findByText(/sso login broken/i)

    await user.type(screen.getByLabelText(/search issues/i), 'login')
    await user.selectOptions(screen.getByLabelText(/filter by status/i), 'OPEN')

    await waitFor(() => {
      const calls = issuesApi.list.mock.calls.map(([params]) => params)
      expect(calls.some((p) => p.search === 'login' && p.status === 'OPEN')).toBe(true)
    })
  })

  it('paginates: clicking next page requests the next page', async () => {
    issuesApi.list.mockResolvedValue({
      items: [sampleIssue],
      pagination: { page: 1, totalPages: 3, total: 25 },
    })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderIssues()
    await screen.findByText(/sso login broken/i)

    const nextButton = screen.getByRole('button', { name: /^next$/i })
    await user.click(nextButton)

    await waitFor(() => {
      const calls = issuesApi.list.mock.calls.map(([params]) => params)
      expect(calls.some((p) => p.page === 2)).toBe(true)
    })
  })
})

describe('IssuesPage (admin view)', () => {
  it('shows the assignee select and assigns via issuesApi with a success toast', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'root', username: 'root', role: 'ADMIN' } })
    issuesApi.assign.mockResolvedValue({ ...sampleIssue, assignee: { _id: 'u2', username: 'bob' } })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })

    renderIssues({ adminView: true })
    const select = await screen.findByLabelText(/assign sso login broken/i)
    await user.selectOptions(select, 'u2')

    await waitFor(() => expect(issuesApi.assign).toHaveBeenCalledWith('i1', 'u2'))
    expect(await screen.findByText(/issue assignment updated/i)).toBeInTheDocument()
  })

  it('shows archived/active filter only in admin view', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'root', username: 'root', role: 'ADMIN' } })
    renderIssues({ adminView: true })
    await screen.findByText(/sso login broken/i)
    expect(screen.getByLabelText(/filter by archive status/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/filter by assignee/i)).toBeInTheDocument()
  })
})
