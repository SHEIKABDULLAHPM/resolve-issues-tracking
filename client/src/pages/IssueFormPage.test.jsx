import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import IssueFormPage from './IssueFormPage.jsx'

const mockUseAuth = vi.fn()
vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}))
vi.mock('../api/issues.js', () => ({
  issuesApi: { get: vi.fn(), create: vi.fn(), update: vi.fn() },
}))
vi.mock('../api/admin.js', () => ({
  adminApi: { activeCategories: vi.fn(), users: vi.fn() },
}))

import { issuesApi } from '../api/issues.js'
import { adminApi } from '../api/admin.js'
import { ToastProvider } from '../context/ToastContext.jsx'

function renderForm(initialPath) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ToastProvider>
        <Routes>
          <Route path="/issues/new" element={<IssueFormPage />} />
          <Route path="/issues/:id/edit" element={<IssueFormPage />} />
          <Route path="/issues/:id" element={<div>Issue detail destination</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockUseAuth.mockReturnValue({ user: { id: 'u1', username: 'alice', role: 'USER' } })
  adminApi.activeCategories.mockResolvedValue([{ _id: 'c1', name: 'Backend' }])
  adminApi.users.mockResolvedValue([{ id: 'u2', username: 'bob', email: 'bob@example.com', isActive: true }])
  issuesApi.create.mockResolvedValue({ _id: 'i-new' })
  issuesApi.update.mockResolvedValue({ _id: 'i1' })
  issuesApi.get.mockResolvedValue({
    _id: 'i1',
    title: 'Existing issue',
    description: 'Details',
    priority: 'MEDIUM',
    status: 'OPEN',
    reporter: { _id: 'u1', username: 'alice' },
    assignee: null,
    category: { _id: 'c1', name: 'Backend', isActive: true },
  })
})

describe('IssueFormPage create', () => {
  it('validates the title (min 3 chars) before submitting', async () => {
    const user = userEvent.setup()
    renderForm('/issues/new')
    const title = await screen.findByLabelText(/issue title/i)

    await user.type(title, 'ab')
    await user.click(screen.getByRole('button', { name: /create issue/i }))

    expect(await screen.findByText(/title must be at least 3 characters/i)).toBeInTheDocument()
    expect(issuesApi.create).not.toHaveBeenCalled()
  })

  it('creates an issue with the chosen priority and category, then navigates to detail', async () => {
    const user = userEvent.setup()
    renderForm('/issues/new')

    await user.type(await screen.findByLabelText(/issue title/i), 'Cannot login via SSO')
    await user.type(screen.getByLabelText(/description/i), 'SSO returns 500')
    await user.selectOptions(screen.getByLabelText(/^category$/i), 'c1')
    await user.selectOptions(screen.getByLabelText(/^priority$/i), 'HIGH')
    await user.click(screen.getByRole('button', { name: /^create issue$/i }))

    await waitFor(() => expect(issuesApi.create).toHaveBeenCalled())
    const payload = issuesApi.create.mock.calls[0][0]
    expect(payload).toMatchObject({ title: 'Cannot login via SSO', priority: 'HIGH', category: 'c1' })
    expect(await screen.findByText(/issue detail destination/i)).toBeInTheDocument()
    expect(await screen.findByText(/issue created/i)).toBeInTheDocument()
  })

  it('shows an error toast when creation fails', async () => {
    const user = userEvent.setup()
    issuesApi.create.mockRejectedValueOnce(new Error('Category is inactive'))
    renderForm('/issues/new')

    await user.type(await screen.findByLabelText(/issue title/i), 'Cannot login via SSO')
    await user.click(screen.getByRole('button', { name: /^create issue$/i }))

    expect(await screen.findByText(/category is inactive/i)).toBeInTheDocument()
  })
})

describe('IssueFormPage edit', () => {
  it('prefills values and updates only the changed title', async () => {
    const user = userEvent.setup()
    renderForm('/issues/i1/edit')

    const title = await screen.findByLabelText(/issue title/i)
    await waitFor(() => expect(title).toHaveValue('Existing issue'))
    await user.clear(title)
    await user.type(title, 'Renamed issue')
    await user.click(screen.getByRole('button', { name: /save changes/i }))

    await waitFor(() => expect(issuesApi.update).toHaveBeenCalled())
    const [id, payload] = issuesApi.update.mock.calls[0]
    expect(id).toBe('i1')
    expect(payload.title).toBe('Renamed issue')
  })

  it('shows a permission error when the user cannot edit the issue', async () => {
    issuesApi.get.mockResolvedValueOnce({
      _id: 'i1',
      title: 'Someone else issue',
      description: '',
      priority: 'LOW',
      status: 'IN_PROGRESS',
      reporter: { _id: 'other', username: 'mallory' },
      assignee: { _id: 'other2', username: 'eve' },
      category: null,
    })
    renderForm('/issues/i1/edit')
    expect(await screen.findByText(/do not have permission to edit this issue/i)).toBeInTheDocument()
  })
})
