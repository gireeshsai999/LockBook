import React, { useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { RouterProvider, useRouter } from './context/RouterContext';
import { SessionProvider, useSession } from './context/SessionContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { LandingPage } from './pages/LandingPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { RecoverPage } from './pages/RecoverPage';
import { SecurityPage } from './pages/SecurityPage';
import { SettingsPage } from './pages/SettingsPage';
import { SigninPage } from './pages/SigninPage';
import { SignupPage } from './pages/SignupPage';
import { VaultPage } from './pages/VaultPage';

const AppRoutes: React.FC = () => {
  const { pathname, navigate } = useRouter();
  const { session } = useSession();

  const isProtected = pathname === '/vault' || pathname === '/settings';

  useEffect(() => {
    if (isProtected && !session) {
      navigate('/signin', { replace: true });
    }
  }, [isProtected, session, navigate]);

  if (pathname === '/') return <LandingPage />;
  if (pathname === '/signin') return <SigninPage />;
  if (pathname === '/signup') return <SignupPage />;
  if (pathname === '/recover') return <RecoverPage />;
  if (pathname === '/security') return <SecurityPage />;
  if (pathname === '/privacy') return <PrivacyPage />;
  if (pathname === '/vault') return session ? <VaultPage /> : null;
  if (pathname === '/settings') return session ? <SettingsPage /> : null;

  return <LandingPage />;
};

export const App: React.FC = () => (
  <MotionConfig reducedMotion="user">
    <ThemeProvider>
      <RouterProvider>
        <ToastProvider>
          <SessionProvider>
            <AppRoutes />
          </SessionProvider>
        </ToastProvider>
      </RouterProvider>
    </ThemeProvider>
  </MotionConfig>
);

export default App;
