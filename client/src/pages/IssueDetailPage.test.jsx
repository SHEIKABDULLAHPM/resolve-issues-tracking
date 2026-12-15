import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import IssueDetailPage from './IssueDetailPage.jsx'

const mockUseAuth = vi.fn()
vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}))
vi.mock('../api/issues.js', () => ({
  issuesApi: { get: vi.fn(), activity: vi.fn(), comments: vi.fn(), addComment: vi.fn(), transition: vi.fn(), assign: vi.fn(), archive: vi.fn(), restore: vi.fn() },
}))
vi.mock('../api/admin.js', () => ({
  adminApi: { users: vi.fn() },
}))

import { issuesApi } from '../api/issues.js'
import { adminApi } from '../api/admin.js'
import { ToastProvider } from '../context/ToastContext.jsx'

const baseIssue = {
  _id: 'i123456789',
  title: 'SSO login broken',
  description: 'Cannot sign in via SSO',
  status: 'OPEN',
  priority: 'HIGH',
  reporter: { _id: 'u1', username: 'alice', email: 'alice@example.com' },
  assignee: { _id: 'u1', username: 'alice', email: 'alice@example.com' },
  category: { _id: 'c1', name: 'Backend' },
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-02T00:00:00.000Z',
  archivedAt: null,
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/issues/i123456789']}>
      <ToastProvider>
        <Routes>
          <Route path="/issues/:id" element={<IssueDetailPage />} />
          <Route path="/issues" element={<div>Issues list destination</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockUseAuth.mockReturnValue({ user: { id: 'u1', username: 'alice', role: 'USER' } })
  issuesApi.get.mockResolvedValue({ ...baseIssue })
  issuesApi.activity.mockResolvedValue([
    { _id: 'act2', action: 'STATUS_CHANGED', actor: { username: 'alice' }, changes: [{ field: 'status', from: 'OPEN', to: 'IN_PROGRESS' }], createdAt: '2025-01-03T00:00:00.000Z' },
    { _id: 'act1', action: 'CREATED', actor: { username: 'alice' }, changes: [], createdAt: '2025-01-01T00:00:00.000Z' },
  ])
  issuesApi.comments.mockResolvedValue([
    { _id: 'cm1', content: 'Reproduced locally', author: { username: 'bob' }, createdAt: '2025-01-02T00:00:00.000Z' },
  ])
  issuesApi.addComment.mockResolvedValue({ _id: 'cm2', content: 'Working on it', createdAt: '2025-01-04T00:00:00.000Z' })
  adminApi.users.mockResolvedValue([{ id: 'u2', username: 'bob', email: 'bob@example.com', isActive: true }])
})

describe('IssueDetailPage', () => {
  it('renders issue details, comments, and the activity timeline oldest-first', async () => {
    renderDetail()
    expect(await screen.findByText(/sso login broken/i)).toBeInTheDocument()
    expect(screen.getByText(/cannot sign in via sso/i)).toBeInTheDocument()
    expect(screen.getByText(/reproduced locally/i)).toBeInTheDocument()

    expect(await screen.findByText(/created this issue/i)).toBeInTheDocument()
    expect(screen.getByText(/changed the status/i)).toBeInTheDocument()
    // Oldest-first display: CREATED appears before STATUS_CHANGED in the DOM order.
    const timelineText = document.body.textContent
    expect(timelineText.indexOf('created this issue')).toBeLessThan(timelineText.indexOf('changed the status'))
  })

  it('posts a comment through the API and appends it to the list with a toast', async () => {
    const user = userEvent.setup()
    renderDetail()
    await screen.findByText(/reproduced locally/i)

    await user.type(screen.getByLabelText(/add a comment/i), 'Working on it')
    await user.click(screen.getByRole('button', { name: /post comment/i }))

    await waitFor(() => expect(issuesApi.addComment).toHaveBeenCalledWith('i123456789', 'Working on it'))
    expect(await screen.findAllByText(/working on it/i)).not.toHaveLength(0)
    expect(await screen.findByText(/comment added/i)).toBeInTheDocument()
  })

  it('rejects an empty comment client-side', async () => {
    const user = userEvent.setup()
    renderDetail()
    await screen.findByText(/reproduced locally/i)

    await user.click(screen.getByRole('button', { name: /post comment/i }))
    expect(await screen.findByText(/write a comment before posting/i)).toBeInTheDocument()
    expect(issuesApi.addComment).not.toHaveBeenCalled()
  })

  it('offers only valid next statuses to the assignee and transitions on click', async () => {
    const user = userEvent.setup()
    issuesApi.get.mockResolvedValue({ ...baseIssue, status: 'OPEN' })
    issuesApi.transition.mockResolvedValue({})
    renderDetail()

    const next = await screen.findByRole('button', { name: /in progress/i })
    await user.click(next)

    await waitFor(() => expect(issuesApi.transition).toHaveBeenCalledWith('i123456789', 'IN_PROGRESS'))
    expect(await screen.findByText(/issue moved to in progress/i)).toBeInTheDocument()
  })

  it('hides the comment form and status actions for archived issues (read-only)', async () => {
    issuesApi.get.mockResolvedValue({ ...baseIssue, archivedAt: '2025-01-05T00:00:00.000Z' })
    renderDetail()

    expect(await screen.findByText(/this issue is archived and read-only/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /post comment/i })).not.toBeInTheDocument()
  })

  it('shows an empty activity state when there is no history', async () => {
    issuesApi.activity.mockResolvedValue([])
    renderDetail()
    expect(await screen.findByText(/no activity yet/i)).toBeInTheDocument()
  })
})
