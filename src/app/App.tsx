import { AppRouter } from '@/app/router';
import { SessionProvider } from '@/shared/auth';

export function App() {
  return (
    <SessionProvider>
      <AppRouter />
    </SessionProvider>
  );
}
