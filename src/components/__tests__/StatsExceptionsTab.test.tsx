import {
  resetChromeStorageMock,
  restoreChromeStorageMock,
  setupChromeStorageMock,
} from '@/__fixtures__/helpers/chrome/storageMock';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type ChartSeries = { id: string; label: string; data: number[]; stack: string };
type ChartProps = { series: ChartSeries[]; yAxis: { data: string[] }[] };
type GridProps = {
  rows: Record<string, unknown>[];
  columns: { field: string; headerName: string; type?: string }[];
  columnVisibilityModel: Record<string, boolean>;
  initialState: { sorting: { sortModel: { field: string; sort: string }[] } };
};

const chart = vi.hoisted(() => ({ props: undefined as unknown }));
const grid = vi.hoisted(() => ({ props: undefined as unknown }));

// The chart and grid don't render usefully in jsdom; capture what they were given instead.
vi.mock('@mui/x-charts/BarChart', () => ({
  BarChart: (props: unknown) => {
    chart.props = props;
    return <div data-testid="mock-bar-chart" />;
  },
}));
vi.mock('@mui/x-data-grid', () => ({
  DataGrid: (props: unknown) => {
    grid.props = props;
    return <div data-testid="mock-data-grid" />;
  },
}));

import { StatsExceptionsTab } from '../StatsExceptionsTab';

const counters = {
  searchQueryCount: 1,
  successCount: 1,
  failureCount: 0,
  uniqueProductCount: 0,
  parseErrorCount: 0,
};

const stats: SupplierStatsData = {
  '2026-07-18': {
    Ambeed: { ...counters, exceptionCounts: { rate_limited: 3, parse: 1 } },
    VWR: { ...counters, exceptionCounts: { challenge: 5, auth: 2 } },
    Loudwolf: { ...counters },
  },
};

const chartProps = () => chart.props as ChartProps;
const gridProps = () => grid.props as GridProps;
const seriesIds = () => chartProps().series.map((series) => series.id);

describe('StatsExceptionsTab', () => {
  beforeAll(() => {
    setupChromeStorageMock();
  });

  beforeEach(() => {
    resetChromeStorageMock();
    chart.props = undefined;
    grid.props = undefined;
  });

  afterAll(() => {
    restoreChromeStorageMock();
  });

  it('shows an empty state when no supplier threw anything', () => {
    render(<StatsExceptionsTab stats={{ '2026-07-18': { Loudwolf: { ...counters } } }} />);

    expect(screen.getByText('No exceptions recorded in this range.')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-bar-chart')).not.toBeInTheDocument();
  });

  it('charts one bar per supplier with a stacked series per exception type', () => {
    render(<StatsExceptionsTab stats={stats} />);

    expect(chartProps().yAxis[0].data).toEqual(['VWR', 'Ambeed']);
    expect(seriesIds()).toEqual(['rate_limited', 'challenge', 'parse', 'other']);
    const bySeries = Object.fromEntries(chartProps().series.map((s) => [s.id, s.data]));
    expect(bySeries).toEqual({
      rate_limited: [0, 3],
      challenge: [5, 0],
      parse: [0, 1],
      other: [2, 0],
    });
    expect(new Set(chartProps().series.map((s) => s.stack)).size).toBe(1);
  });

  it('lists a sortable numeric column per exception type plus a total', () => {
    render(<StatsExceptionsTab stats={stats} />);

    const { columns, rows, initialState } = gridProps();
    expect(columns.map((column) => column.field)).toEqual([
      'supplier',
      'rate_limited',
      'challenge',
      'parse',
      'auth',
      'total',
    ]);
    expect(columns.slice(1).every((column) => column.type === 'number')).toBe(true);
    expect(rows).toEqual([
      { id: 'VWR', supplier: 'VWR', rate_limited: 0, challenge: 5, parse: 0, auth: 2, total: 7 },
      {
        id: 'Ambeed',
        supplier: 'Ambeed',
        rate_limited: 3,
        challenge: 0,
        parse: 1,
        auth: 0,
        total: 4,
      },
    ]);
    expect(initialState.sorting.sortModel).toEqual([{ field: 'total', sort: 'desc' }]);
  });

  it('hides an exception type from the chart, the table and the totals when its chip is clicked', () => {
    render(<StatsExceptionsTab stats={stats} />);
    const chip = screen.getByRole('button', { name: 'Bot check' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(chip);

    expect(chip).toHaveAttribute('aria-pressed', 'false');
    expect(seriesIds()).toEqual(['rate_limited', 'parse', 'other']);
    expect(gridProps().columnVisibilityModel).toMatchObject({ challenge: false, parse: true });
    expect(gridProps().rows.find((row) => row.supplier === 'VWR')?.total).toBe(2);

    fireEvent.click(chip);
    expect(seriesIds()).toContain('challenge');
  });

  it('drops a supplier whose only exceptions are hidden', () => {
    render(<StatsExceptionsTab stats={stats} />);

    fireEvent.click(screen.getByRole('button', { name: 'Bot check' }));
    fireEvent.click(screen.getByRole('button', { name: 'Auth' }));

    expect(chartProps().yAxis[0].data).toEqual(['Ambeed']);
    expect(gridProps().rows.map((row) => row.supplier)).toEqual(['Ambeed']);
  });

  it('deselects and reselects every supplier with the None and All buttons', () => {
    render(<StatsExceptionsTab stats={stats} />);

    fireEvent.click(screen.getByRole('button', { name: 'None' }));
    expect(screen.getByText('Nothing to show for this selection.')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-bar-chart')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(chartProps().yAxis[0].data).toEqual(['VWR', 'Ambeed']);
  });

  it('removes a single supplier through the picker', () => {
    render(<StatsExceptionsTab stats={stats} />);

    fireEvent.mouseDown(screen.getByLabelText('Suppliers'));
    fireEvent.click(screen.getByRole('option', { name: 'VWR' }));

    expect(chartProps().yAxis[0].data).toEqual(['Ambeed']);
    expect(gridProps().rows.map((row) => row.supplier)).toEqual(['Ambeed']);
  });
});
