import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { apiErrorMessage } from '../../api/client.js';
import { Field, Button } from '../../components/ui.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import AuthFrame from './AuthFrame.jsx';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

export default function LoginPage() {
  const { user, loading, login, demoLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState('');
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  if (loading) return null;
  if (user) return <Navigate to="/dashboard" replace />;

  async function submit(values) {
    setServerError('');
    try {
      await login(values);
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true });
    } catch (error) {
      setServerError(apiErrorMessage(error));
    }
  }

  async function submitDemo() {
    setServerError('');
    setDemoSubmitting(true);
    try {
      await demoLogin();
      navigate(location.state?.from?.pathname || '/dashboard', { replace: true });
    } catch (error) {
      setServerError(apiErrorMessage(error));
    } finally {
      setDemoSubmitting(false);
    }
  }

  return (
    <AuthFrame
      eyebrow="Welcome back"
      heading="Sign in to ResolveIQ"
      description="Use your account to continue to your issue workspace."
      footer={<>New to ResolveIQ? <Link to="/register">Create an account</Link></>}
    >
      {serverError && <div className="auth-error" role="alert">{serverError}</div>}
      <form className="auth-form" onSubmit={handleSubmit(submit)} noValidate>
        <Field id="email" label="Email address" type="email" autoComplete="email" placeholder="you@company.com" {...register('email')} error={errors.email?.message} />
        <Field id="password" label="Password" type="password" autoComplete="current-password" placeholder="Your password" {...register('password')} error={errors.password?.message} />
        <Button type="submit" disabled={isSubmitting || demoSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</Button>
        <Button type="button" variant="secondary" disabled={isSubmitting || demoSubmitting} onClick={submitDemo}>
          {demoSubmitting ? 'Opening demo…' : 'Continue with demo account'}
        </Button>
      </form>
    </AuthFrame>
  );
}
