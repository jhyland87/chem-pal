import { Logger } from '@/utils/Logger';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Production React does not export `captureOwnerStack`.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  captureOwnerStack: undefined,
}));

vi.mock('@/helpers/errorBuffer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/helpers/errorBuffer')>();
  return { ...actual, recordError: async () => {}, installErrorCapture: () => {} };
});

const { default: ErrorBoundary } = await import('../ErrorBoundary');

/** A child that throws on render, to trip the boundary. */
function Boom(): never {
  throw new Error('kaboom');
}

describe('ErrorBoundary in a production React build', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('still shows the fallback and logs the original error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fatal = vi.spyOn(Logger.prototype, 'fatal').mockImplementation(() => undefined);

    render(
      <ErrorBoundary fallback={<p>fallback</p>}>
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByText('fallback')).toBeInTheDocument();
    expect(fatal).toHaveBeenCalledWith(
      'Component render error: kaboom',
      expect.objectContaining({ ownerStack: undefined }),
    );
  });
});
