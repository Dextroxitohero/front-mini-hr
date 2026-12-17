import { AppRouter } from '@/app/router';
import { SessionProvider } from '@/shared/auth';
import { Toaster } from '@/shared/ui/toast';

export function App() {
  return (
    <SessionProvider>
      <AppRouter />
      <Toaster position="top-right" closeButton />
    </SessionProvider>
  );
}
