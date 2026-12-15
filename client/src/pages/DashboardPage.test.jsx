import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import DashboardPage from './DashboardPage.jsx'
import AdminDashboardPage from './admin/AdminDashboardPage.jsx'

const mockUseAuth = vi.fn()
vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}))

vi.mock('../api/dashboard.js', () => ({
  dashboardApi: { stats: vi.fn() },
}))
vi.mock('../api/issues.js', () => ({
  issuesApi: { list: vi.fn(), listAll: vi.fn() },
}))
vi.mock('../api/admin.js', () => ({
  adminApi: { users: vi.fn(), categories: vi.fn() },
}))

import { dashboardApi } from '../api/dashboard.js'
import { issuesApi } from '../api/issues.js'
import { adminApi } from '../api/admin.js'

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

beforeEach(() => {
  vi.clearAllMocks()
  mockUseAuth.mockReturnValue({ user: { username: 'alice', role: 'USER' } })
  dashboardApi.stats.mockResolvedValue({
    total: 3, open: 2, resolved: 1, OPEN: 2, IN_PROGRESS: 0, RESOLVED: 1, CLOSED: 0,
  })
  issuesApi.list.mockResolvedValue({ items: [sampleIssue], pagination: { totalPages: 1 } })
  issuesApi.listAll.mockResolvedValue([sampleIssue])
  adminApi.users.mockResolvedValue([
    { id: 'u1', username: 'alice', isActive: true },
    { id: 'u2', username: 'bob', isActive: true },
  ])
  adminApi.categories.mockResolvedValue([
    { _id: 'c1', name: 'Backend', isActive: true },
    { _id: 'c2', name: 'Frontend', isActive: false },
  ])
})

describe('DashboardPage (USER)', () => {
  it('shows loading state then renders stats cards and recent issues', async () => {
    render(<MemoryRouter><DashboardPage /></MemoryRouter>)
    expect(screen.getAllByText(/loading/i).length).toBeGreaterThan(0)

    expect(await screen.findByText(/total issues/i)).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(await screen.findByText(/sso login broken/i)).toBeInTheDocument()
  })

  it('shows the empty state when there are no issues', async () => {
    dashboardApi.stats.mockResolvedValueOnce({
      total: 0, open: 0, resolved: 0, OPEN: 0, IN_PROGRESS: 0, RESOLVED: 0, CLOSED: 0,
    })
    issuesApi.list.mockResolvedValueOnce({ items: [], pagination: { totalPages: 1 } })
    issuesApi.listAll.mockResolvedValueOnce([])

    render(<MemoryRouter><DashboardPage /></MemoryRouter>)
    expect(await screen.findByText(/no issues yet/i)).toBeInTheDocument()
    expect(screen.getByText(/create an issue to start tracking work/i)).toBeInTheDocument()
  })

  it('shows an error state when stats fail to load', async () => {
    dashboardApi.stats.mockRejectedValueOnce(new Error('Request failed'))
    render(<MemoryRouter><DashboardPage /></MemoryRouter>)
    expect(await screen.findByRole('button', { name: /try again/i })).toBeInTheDocument()
  })
})

describe('AdminDashboardPage', () => {
  it('renders admin cards, priority/category distributions, and workload', async () => {
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>)

    expect(await screen.findByText(/workspace overview/i)).toBeInTheDocument()
    expect(screen.getByText(/priority distribution/i)).toBeInTheDocument()
    expect(screen.getByText(/category distribution/i)).toBeInTheDocument()
    expect(screen.getAllByText(/team workload/i).length).toBeGreaterThan(0)
    // Workspace counts panel present (the word "Users" appears in multiple stat cards too)
    expect(screen.getAllByText(/users/i).length).toBeGreaterThan(0)
  })

  it('shows empty state when no issues are reported', async () => {
    dashboardApi.stats.mockResolvedValueOnce({
      total: 0, open: 0, resolved: 0, OPEN: 0, IN_PROGRESS: 0, RESOLVED: 0, CLOSED: 0,
    })
    issuesApi.listAll.mockResolvedValueOnce([])

    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>)
    expect(await screen.findByText(/no issues reported/i)).toBeInTheDocument()
  })
})
