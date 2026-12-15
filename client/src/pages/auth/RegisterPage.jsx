import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { apiErrorMessage } from '../../api/client.js';
import { Button, Field } from '../../components/ui.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import AuthFrame from './AuthFrame.jsx';

const schema = z.object({
  username: z.string().trim().min(3, 'Use at least 3 characters').max(30, 'Use 30 characters or fewer')
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Use letters, numbers, dots, underscores or hyphens'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Use at least 8 characters').max(200, 'Password is too long'),
});

export default function RegisterPage() {
  const { user, loading, register: signUp } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { username: '', email: '', password: '' },
  });

  if (loading) return null;
  if (user) return <Navigate to="/dashboard" replace />;

  async function submit(values) {
    setServerError('');
    try {
      await signUp(values);
      navigate('/dashboard', { replace: true });
    } catch (error) {
      setServerError(apiErrorMessage(error));
    }
  }

  return (
    <AuthFrame
      eyebrow="Get started"
      heading="Create your account"
      description="Set up your workspace identity to report and track issues."
      footer={<>Already registered? <Link to="/login">Sign in</Link></>}
    >
      {serverError && <div className="auth-error" role="alert">{serverError}</div>}
      <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
        <Field id="username" label="Username" autoComplete="username" placeholder="jordan.lee" {...register('username')} error={errors.username?.message} />
        <Field id="email" label="Email address" type="email" autoComplete="email" placeholder="you@company.com" {...register('email')} error={errors.email?.message} />
        <Field id="password" label="Password" type="password" autoComplete="new-password" placeholder="At least 8 characters" {...register('password')} error={errors.password?.message} />
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Creating account…' : 'Create account'}</Button>
      </form>
    </AuthFrame>
  );
}
