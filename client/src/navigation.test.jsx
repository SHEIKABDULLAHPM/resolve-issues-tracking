import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { RequireAuth, RequireAdmin } from './components/ProtectedRoute.jsx'

const mockUseAuth = vi.fn()
vi.mock('./context/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}))

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}</div>
}

function renderRoutes(initialPath) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/login" element={<><div>Login page</div><LocationProbe /></>} />
        <Route path="/dashboard" element={<><div>User dashboard</div><LocationProbe /></>} />
        <Route element={<RequireAuth />}>
          <Route path="/issues" element={<><div>Issues list</div><LocationProbe /></>} />
          <Route element={<RequireAdmin />}>
            <Route path="/admin" element={<><div>Admin home</div><LocationProbe /></>} />
          </Route>
        </Route>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('RequireAuth', () => {
  it('shows a loading state while the session is being restored', () => {
    mockUseAuth.mockReturnValue({ user: null, loading: true })
    renderRoutes('/issues')
    expect(screen.queryByText(/issues list/i)).not.toBeInTheDocument()
    expect(screen.getAllByText(/loading/i).length).toBeGreaterThan(0)
  })

  it('redirects unauthenticated users to /login preserving the intended path', async () => {
    mockUseAuth.mockReturnValue({ user: null, loading: false })
    renderRoutes('/issues')
    expect(await screen.findByText(/login page/i)).toBeInTheDocument()
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
  })

  it('allows an authenticated USER through to protected content', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u1', role: 'USER' }, loading: false })
    renderRoutes('/issues')
    expect(await screen.findByText(/issues list/i)).toBeInTheDocument()
  })
})

describe('RequireAdmin', () => {
  it('redirects a plain USER away from admin routes to /dashboard', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'u1', role: 'USER' }, loading: false })
    renderRoutes('/admin')
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/dashboard')
    })
    expect(screen.queryByText(/admin home/i)).not.toBeInTheDocument()
  })

  it('allows an ADMIN through to admin content', async () => {
    mockUseAuth.mockReturnValue({ user: { id: 'a1', role: 'ADMIN' }, loading: false })
    renderRoutes('/admin')
    expect(await screen.findByText(/admin home/i)).toBeInTheDocument()
  })

  it('redirects an unauthenticated user to /login before admin checks run', async () => {
    mockUseAuth.mockReturnValue({ user: null, loading: false })
    renderRoutes('/admin')
    expect(await screen.findByText(/login page/i)).toBeInTheDocument()
  })
})
