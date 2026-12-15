import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminCategoriesPage from './AdminCategoriesPage.jsx'

vi.mock('../../api/admin.js', () => ({
  adminApi: { categories: vi.fn(), createCategory: vi.fn(), updateCategory: vi.fn(), setCategoryActive: vi.fn() },
}))

import { adminApi } from '../../api/admin.js'
import { ToastProvider } from '../../context/ToastContext.jsx'

const categories = [
  { _id: 'c1', name: 'Backend', description: 'Server issues', isActive: true, updatedAt: '2025-01-01T00:00:00.000Z' },
  { _id: 'c2', name: 'Frontend', description: 'UI issues', isActive: false, updatedAt: '2025-01-02T00:00:00.000Z' },
]

function renderPage() {
  return render(
    <ToastProvider>
      <AdminCategoriesPage />
    </ToastProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  adminApi.categories.mockResolvedValue([...categories])
  adminApi.createCategory.mockResolvedValue({ _id: 'c3', name: 'Mobile' })
  adminApi.updateCategory.mockResolvedValue({})
  adminApi.setCategoryActive.mockResolvedValue({ referencingIssues: 2 })
})

describe('AdminCategoriesPage', () => {
  it('renders categories with status badges', async () => {
    renderPage()
    expect(await screen.findByText(/Backend/)).toBeInTheDocument()
    expect(screen.getByText(/Frontend/)).toBeInTheDocument()
    expect(screen.getByText('ACTIVE')).toBeInTheDocument()
    expect(screen.getByText('INACTIVE')).toBeInTheDocument()
  })

  it('filters by search text and activation status client-side', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/Backend/)

    await user.selectOptions(screen.getByLabelText(/filter categories by activation/i), 'active')
    expect(screen.getByText(/Backend/)).toBeInTheDocument()
    expect(screen.queryByText(/Frontend/)).not.toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText(/filter categories by activation/i), 'all')
    await user.type(screen.getByLabelText(/search categories/i), 'front')
    expect(screen.getByText(/Frontend/)).toBeInTheDocument()
    expect(screen.queryByText(/Backend/)).not.toBeInTheDocument()
  })

  it('creates a category through the modal with validation', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/Backend/)

    await user.click(screen.getByRole('button', { name: /new category/i }))
    await user.click(screen.getByRole('button', { name: /^create category$/i }))
    expect(await screen.findByText(/use at least 2 characters/i)).toBeInTheDocument()
    expect(adminApi.createCategory).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText(/^name$/i), 'Mobile')
    await user.type(screen.getByLabelText(/^description$/i), 'Mobile app issues')
    await user.click(screen.getByRole('button', { name: /^create category$/i }))

    await waitFor(() => expect(adminApi.createCategory).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Mobile' }),
    ))
    expect(await screen.findByText(/category created/i)).toBeInTheDocument()
  })

  it('deactivates through a confirmation dialog and reports referencing issues', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/Backend/)

    await user.click(screen.getByRole('button', { name: /deactivate Backend/i }))
    expect(await screen.findByText(/deactivate category\?/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^deactivate category$/i }))

    await waitFor(() => expect(adminApi.setCategoryActive).toHaveBeenCalledWith('c1', false))
    expect(await screen.findByText(/category deactivated\. 2 existing issue\(s\) keep this category reference/i)).toBeInTheDocument()
  })

  it('activates an inactive category directly', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText(/Frontend/)

    await user.click(screen.getByRole('button', { name: /^activate$/i }))
    await waitFor(() => expect(adminApi.setCategoryActive).toHaveBeenCalledWith('c2', true))
    expect(await screen.findByText(/Frontend is active again/i)).toBeInTheDocument()
  })
})
