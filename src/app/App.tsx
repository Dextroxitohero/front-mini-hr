import { AppProviders } from '@/app/providers';
import { AppRouter } from '@/app/router';
import { Toaster } from '@/shared/ui/toast';

export function App() {
  return (
    <AppProviders>
      <AppRouter />
      <Toaster position="top-right" closeButton />
    </AppProviders>
  );
}
