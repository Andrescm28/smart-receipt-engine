import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import AccessSecurity from './AccessSecurity';

const mocks = vi.hoisted(() => ({
  roles: [] as string[],
  from: vi.fn(),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'test-user' }, roles: mocks.roles }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from } }));

function openPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><AccessSecurity /></MemoryRouter></QueryClientProvider>);
}

afterEach(() => { cleanup(); mocks.from.mockReset(); });

describe('cashier access preparation permissions', () => {
  it.each(['cashier', 'inventory', 'accountant'])('does not request the private list for %s', (role) => {
    mocks.roles = [role];
    openPage();
    expect(screen.getByText('Solo el administrador puede gestionar esta configuración.')).toBeInTheDocument();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('allows administrator preparation without offering unsafe activation', async () => {
    mocks.roles = ['admin'];
    mocks.from.mockImplementation((table: string) => {
      const chain = {
        select: vi.fn(() => chain),
        order: vi.fn(() => chain),
        eq: vi.fn(() => chain),
        range: vi.fn(async () => ({ data: [], count: 0, error: null })),
        single: vi.fn(async () => ({ data: { restriction_enabled: false }, error: null })),
      };
      expect(['cashier_allowed_ips', 'cashier_access_settings']).toContain(table);
      return chain;
    });
    openPage();
    expect(await screen.findByRole('button', { name: 'Activación pendiente' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Agregar IP' })).toBeEnabled();
    expect(screen.getByText('Restricción desactivada')).toBeInTheDocument();
  });
});