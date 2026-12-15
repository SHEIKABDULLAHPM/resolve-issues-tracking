import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import LoginPage from './LoginPage.jsx'
import RegisterPage from './RegisterPage.jsx'

const mockUseAuth = vi.fn()

vi.mock('../../context/AuthContext.jsx', () => ({
  useAuth: () => mockUseAuth(),
}))

function renderWithRouter(node) {
  return render(<MemoryRouter>{node}</MemoryRouter>)
}

const baseAuth = {
  user: null,
  loading: false,
  login: vi.fn(async () => ({ id: 'u1', role: 'USER' })),
  demoLogin: vi.fn(async () => ({ id: 'demo', role: 'USER' })),
  register: vi.fn(async () => ({ id: 'u1', role: 'USER' })),
  logout: vi.fn(),
}

beforeEach(() => {
  vi.clearAllMocks()
  mockUseAuth.mockReturnValue({ ...baseAuth })
})

describe('LoginPage', () => {
  it('shows client-side validation errors for invalid email and empty password', async () => {
    const user = userEvent.setup()
    renderWithRouter(<LoginPage />)

    await user.type(screen.getByLabelText(/email address/i), 'not-an-email')
    await user.click(screen.getByRole('button', { name: /^sign in$/i }))

    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument()
    expect(await screen.findByText(/enter your password/i)).toBeInTheDocument()
    expect(baseAuth.login).not.toHaveBeenCalled()
  })

  it('submits valid credentials and shows server error when login is rejected', async () => {
    const user = userEvent.setup()
    const failingLogin = vi.fn(async () => {
      const err = new Error('Invalid credentials')
      err.response = { status: 401, data: { message: 'Invalid credentials' } }
      throw err
    })
    mockUseAuth.mockReturnValue({ ...baseAuth, login: failingLogin })
    renderWithRouter(<LoginPage />)

    await user.type(screen.getByLabelText(/email address/i), 'alice@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'supersecret1')
    await user.click(screen.getByRole('button', { name: /^sign in$/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid credentials/i)
    expect(failingLogin).toHaveBeenCalledWith({
      email: 'alice@example.com',
      password: 'supersecret1',
    })
  })

  it('signs in through the configured demo account', async () => {
    const user = userEvent.setup()
    const demoLogin = vi.fn(async () => ({ id: 'demo', role: 'USER' }))
    mockUseAuth.mockReturnValue({ ...baseAuth, demoLogin })
    renderWithRouter(<LoginPage />)

    await user.click(screen.getByRole('button', { name: /continue with demo account/i }))

    await waitFor(() => expect(demoLogin).toHaveBeenCalledTimes(1))
  })

  it('redirects an already-authenticated user away from the login page', () => {
    mockUseAuth.mockReturnValue({ ...baseAuth, user: { id: 'u1', role: 'USER' } })
    renderWithRouter(<LoginPage />)
    expect(screen.queryByRole('button', { name: /^sign in$/i })).not.toBeInTheDocument()
  })
})

describe('RegisterPage', () => {
  it('enforces username charset and password minimum client-side', async () => {
    const user = userEvent.setup()
    renderWithRouter(<RegisterPage />)

    await user.type(screen.getByLabelText(/^username$/i), 'bad name!')
    await user.type(screen.getByLabelText(/email address/i), 'alice@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'short')
    await user.click(screen.getByRole('button', { name: /create account/i }))

    await waitFor(() => {
      expect(screen.getByText(/use at least 8 characters/i)).toBeInTheDocument()
    })
    expect(baseAuth.register).not.toHaveBeenCalled()
  })

  it('shows a server error message on duplicate registration', async () => {
    const user = userEvent.setup()
    const failingRegister = vi.fn(async () => {
      const err = new Error('User already exists')
      err.response = { status: 409, data: { message: 'User already exists' } }
      throw err
    })
    mockUseAuth.mockReturnValue({ ...baseAuth, register: failingRegister })
    renderWithRouter(<RegisterPage />)

    await user.type(screen.getByLabelText(/^username$/i), 'alice')
    await user.type(screen.getByLabelText(/email address/i), 'alice@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'supersecret1')
    await user.click(screen.getByRole('button', { name: /create account/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/user already exists/i)
    expect(failingRegister).toHaveBeenCalledTimes(1)
  })
})
