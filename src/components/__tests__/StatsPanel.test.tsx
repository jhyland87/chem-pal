import {
  resetChromeStorageMock,
  restoreChromeStorageMock,
  setupChromeStorageMock,
} from '@/__fixtures__/helpers/chrome/storageMock';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// Mock the context
const mockSetPanel = vi.fn();
vi.mock('@/context', () => ({
  useAppContext: () => ({
    setPanel: mockSetPanel,
  }),
}));

// Mock @mui/icons-material to avoid ENFILE from barrel import
vi.mock('@mui/icons-material', () => ({
  Delete: vi.fn((props: any) => <span data-testid="DeleteIcon" {...props} />),
}));

// Mock MUI X Charts — complex SVG components that don't render well in jsdom
vi.mock('@mui/x-charts/PieChart', () => ({
  PieChart: vi.fn(({ series, children }: any) => (
    <div data-testid="mock-pie-chart">
      <div data-testid="pie-series-count">{series?.length ?? 0}</div>
      {children}
    </div>
  )),
}));

vi.mock('@mui/x-charts/LineChart', () => ({
  LineChart: vi.fn(({ series }: any) => (
    <div data-testid="mock-line-chart">
      <div data-testid="line-series-count">{series?.length ?? 0}</div>
    </div>
  )),
}));

vi.mock('@mui/x-charts/hooks', () => ({
  useDrawingArea: () => ({ width: 400, height: 300, left: 0, top: 0 }),
}));

// Mock DataGrid
vi.mock('@mui/x-data-grid', () => ({
  DataGrid: vi.fn(({ rows, columns }: any) => (
    <div data-testid="mock-data-grid">
      <div data-testid="grid-row-count">{rows?.length ?? 0}</div>
      <div data-testid="grid-column-count">{columns?.length ?? 0}</div>
    </div>
  )),
}));

// Mock the stats store
vi.mock('@/utils/SupplierStatsStore', () => ({
  getStats: vi.fn(),
  getRecentRuns: vi.fn(),
  clearStats: vi.fn(),
}));

import { clearStats, getRecentRuns, getStats } from '@/utils/SupplierStatsStore';
import StatsPanel from '../StatsPanel';

const mockGetStats = getStats as ReturnType<typeof vi.fn>;
const mockClearStats = clearStats as ReturnType<typeof vi.fn>;
const mockGetRecentRuns = getRecentRuns as ReturnType<typeof vi.fn>;

describe('StatsPanel', () => {
  beforeAll(() => {
    setupChromeStorageMock();
  });

  beforeEach(() => {
    resetChromeStorageMock();
    mockSetPanel.mockClear();
    mockClearStats.mockResolvedValue(undefined);
    mockGetRecentRuns.mockResolvedValue([]);
  });

  afterAll(() => {
    restoreChromeStorageMock();
  });

  it('renders empty state when no stats exist', async () => {
    mockGetStats.mockResolvedValue({});

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByText('No stats yet. Run a search to start tracking.')).toBeInTheDocument();
    });
    expect(screen.getByText('0 calls')).toBeInTheDocument();
  });

  it('renders the header with back button and title', async () => {
    mockGetStats.mockResolvedValue({});

    render(<StatsPanel />);

    expect(screen.getByText('Supplier Stats')).toBeInTheDocument();
    expect(screen.getByLabelText('Back to search home')).toBeInTheDocument();
  });

  it('renders tabs when data exists', async () => {
    mockGetStats.mockResolvedValue({
      '2026-03-26': {
        Carolina: {
          searchQueryCount: 1,
          successCount: 5,
          failureCount: 0,
          uniqueProductCount: 3,
          parseErrorCount: 0,
        },
      },
    });

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByText('By Supplier')).toBeInTheDocument();
      expect(screen.getByText('Daily')).toBeInTheDocument();
      expect(screen.getByText('Totals')).toBeInTheDocument();
    });
  });

  it('displays total call count in header', async () => {
    mockGetStats.mockResolvedValue({
      '2026-03-26': {
        Carolina: {
          searchQueryCount: 1,
          successCount: 10,
          failureCount: 2,
          uniqueProductCount: 5,
          parseErrorCount: 0,
        },
        Ambeed: {
          searchQueryCount: 1,
          successCount: 3,
          failureCount: 0,
          uniqueProductCount: 2,
          parseErrorCount: 0,
        },
      },
    });

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByText('15 calls')).toBeInTheDocument();
    });
  });

  it.each([
    { label: 'Last search', calls: '2 calls' },
    { label: 'Last hour', calls: '5 calls' },
  ])('narrows to the recent runs for "$label"', async ({ label, calls }) => {
    const supplierStats = (successCount: number) => ({
      Carolina: {
        searchQueryCount: 1,
        successCount,
        failureCount: 0,
        uniqueProductCount: 0,
        parseErrorCount: 0,
      },
    });
    const dayKey = `${new Date().getFullYear()}-01-01`;
    mockGetStats.mockResolvedValue({ [dayKey]: supplierStats(40) });
    mockGetRecentRuns.mockResolvedValue([
      { startedAt: Date.now() - 20 * 60_000, suppliers: supplierStats(3) },
      { startedAt: Date.now() - 60_000, suppliers: supplierStats(2) },
    ]);

    render(<StatsPanel />);
    await waitFor(() => expect(screen.getByText('40 calls')).toBeInTheDocument());

    fireEvent.mouseDown(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: label }));

    await waitFor(() => expect(screen.getByText(calls)).toBeInTheDocument());
  });

  it('renders pie chart on By Supplier tab by default', async () => {
    mockGetStats.mockResolvedValue({
      '2026-03-26': {
        Carolina: {
          searchQueryCount: 1,
          successCount: 5,
          failureCount: 0,
          uniqueProductCount: 3,
          parseErrorCount: 0,
        },
      },
    });

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByTestId('mock-pie-chart')).toBeInTheDocument();
    });

    // Should have HTTP Calls / Parsed Data toggle
    expect(screen.getByText('HTTP Calls')).toBeInTheDocument();
    expect(screen.getByText('Parsed Data')).toBeInTheDocument();
  });

  it('renders pie chart with two series (inner + outer ring)', async () => {
    mockGetStats.mockResolvedValue({
      '2026-03-26': {
        Carolina: {
          searchQueryCount: 1,
          successCount: 5,
          failureCount: 1,
          uniqueProductCount: 3,
          parseErrorCount: 0,
        },
      },
    });

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByTestId('pie-series-count')).toHaveTextContent('2');
    });
  });

  it('shows supplier legend on pie chart tab', async () => {
    mockGetStats.mockResolvedValue({
      '2026-03-26': {
        Carolina: {
          searchQueryCount: 1,
          successCount: 5,
          failureCount: 0,
          uniqueProductCount: 3,
          parseErrorCount: 0,
        },
        Ambeed: {
          searchQueryCount: 1,
          successCount: 2,
          failureCount: 0,
          uniqueProductCount: 1,
          parseErrorCount: 0,
        },
      },
    });

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByText('Carolina')).toBeInTheDocument();
      expect(screen.getByText('Ambeed')).toBeInTheDocument();
    });
  });

  it('shows clear button when data exists', async () => {
    mockGetStats.mockResolvedValue({
      '2026-03-26': {
        Carolina: {
          searchQueryCount: 1,
          successCount: 1,
          failureCount: 0,
          uniqueProductCount: 0,
          parseErrorCount: 0,
        },
      },
    });

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByLabelText('Clear stats')).toBeInTheDocument();
    });
  });

  it('does not show clear button when no data', async () => {
    mockGetStats.mockResolvedValue({});

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByText('0 calls')).toBeInTheDocument();
    });
    expect(screen.queryByLabelText('Clear stats')).not.toBeInTheDocument();
  });

  it("displays singular 'call' for count of 1", async () => {
    mockGetStats.mockResolvedValue({
      '2026-03-26': {
        Carolina: {
          searchQueryCount: 1,
          successCount: 1,
          failureCount: 0,
          uniqueProductCount: 0,
          parseErrorCount: 0,
        },
      },
    });

    render(<StatsPanel />);

    await waitFor(() => {
      expect(screen.getByText('1 call')).toBeInTheDocument();
    });
  });
});
