import { SUPPLIER_ERROR_CODE, type SupplierErrorCode } from '@/constants/common';
import { i18n } from '@/helpers/i18n';
import { aggregateExceptionCounts, type SupplierExceptionRow } from '@/helpers/supplierStats';
import { Autocomplete, Box, Button, Checkbox, Chip, TextField, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { BarChart } from '@mui/x-charts/BarChart';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { useMemo, useState } from 'react';
import styles from './StatsPanel.module.scss';

/** Series colours for the light and dark chart surfaces, one pair per palette slot. */
const SERIES_COLORS: ReadonlyArray<{ light: string; dark: string }> = [
  { light: '#257de0', dark: '#338ced' },
  { light: '#f47230', dark: '#e76624' },
  { light: '#00b894', dark: '#00a888' },
  { light: '#f2a600', dark: '#d28e05' },
  { light: '#ee7fac', dark: '#e24d8b' },
  { light: '#008a17', dark: '#0aac23' },
  { light: '#6a4ce2', dark: '#9887ef' },
  { light: '#ec4647', dark: '#eb6263' },
];

/** Neutral colour shared by every exception type that has no palette slot of its own. */
const OTHER_COLOR = { light: '#8a8a8a', dark: '#9c9c9c' };

/**
 * The exception types that get their own colour, in palette order. The order is fixed so a
 * type keeps its colour whichever others are shown; eight is as many hues as stay tellable
 * apart, so the remaining types share one neutral "Other" series in the chart.
 */
const COLORED_CODES: readonly SupplierErrorCode[] = [
  SUPPLIER_ERROR_CODE.NETWORK,
  SUPPLIER_ERROR_CODE.RATE_LIMITED,
  SUPPLIER_ERROR_CODE.HTTP,
  SUPPLIER_ERROR_CODE.CHALLENGE,
  SUPPLIER_ERROR_CODE.UNEXPECTED_FORMAT,
  SUPPLIER_ERROR_CODE.PARSE,
  SUPPLIER_ERROR_CODE.TIMEOUT,
  SUPPLIER_ERROR_CODE.EMPTY_RESPONSE,
];

/** Every exception type, coloured ones first, in the order the chips and columns appear. */
const ALL_CODES: readonly SupplierErrorCode[] = [
  ...COLORED_CODES,
  ...Object.values(SUPPLIER_ERROR_CODE).filter((code) => !COLORED_CODES.includes(code)),
];

/** Pixels of chart height per supplier bar, and the room the axis needs. */
const BAR_ROW_HEIGHT = 26;
const CHART_PADDING = 70;

/**
 * Props for {@link StatsExceptionsTab}.
 * - `stats` - The recorded stats for the selected range, keyed by date then supplier.
 */
interface StatsExceptionsTabProps {
  readonly stats: SupplierStatsData;
}

/**
 * Looks up the display label of an exception type.
 * @param code - The error code
 * @returns The localized label, e.g. `"Rate limited"`
 * @example
 * ```ts
 * exceptionLabel('rate_limited'); // "Rate limited"
 * ```
 * @source
 */
function exceptionLabel(code: SupplierErrorCode): string {
  return i18n(`stats_exception_${code}`);
}

/**
 * Returns a copy of a set with one value flipped: removed if present, added if not.
 * @param set - The current set
 * @param value - The value to toggle
 * @returns A new set
 * @example
 * ```ts
 * toggled(new Set(['a']), 'a'); // Set {}
 * toggled(new Set(['a']), 'b'); // Set { 'a', 'b' }
 * ```
 * @source
 */
function toggled<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (!next.delete(value)) {
    next.add(value);
  }
  return next;
}

/**
 * Adds up a supplier's exceptions over the given types.
 * @param row - The supplier's counts
 * @param codes - The exception types to include
 * @returns The sum of those types' counts
 * @example
 * ```ts
 * sumCounts({ supplier: 'A', total: 5, counts: { parse: 2, http: 3 } }, ['parse']); // 2
 * ```
 * @source
 */
function sumCounts(row: SupplierExceptionRow, codes: readonly SupplierErrorCode[]): number {
  return codes.reduce((sum, code) => sum + (row.counts[code] ?? 0), 0);
}

/**
 * The Exceptions tab of the supplier stats panel: how many times each supplier threw each kind
 * of supplier error, as a stacked bar chart and a sortable table. Chips switch exception types
 * on and off and a picker does the same for suppliers; both filters apply to the chart and the
 * table alike. The selections last only while the panel is open.
 * @component
 * @category Components
 * @param props - The tab props (see {@link StatsExceptionsTabProps}).
 * @returns The rendered tab, or an empty-state message when nothing was thrown.
 * @example
 * ```tsx
 * <StatsExceptionsTab stats={filterStatsByRange(stats, 'last7')} />
 * ```
 * @source
 */
export function StatsExceptionsTab({ stats }: StatsExceptionsTabProps) {
  const mode = useTheme().palette.mode;
  // What is hidden is stored, not what is shown, so data arriving mid-search shows by default.
  const [hiddenCodes, setHiddenCodes] = useState<ReadonlySet<SupplierErrorCode>>(new Set());
  const [hiddenSuppliers, setHiddenSuppliers] = useState<ReadonlySet<string>>(new Set());

  const rows = useMemo(() => aggregateExceptionCounts(stats), [stats]);
  const presentCodes = useMemo(
    () => ALL_CODES.filter((code) => rows.some((row) => (row.counts[code] ?? 0) > 0)),
    [rows],
  );

  if (rows.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" className={styles['stats-panel__empty']}>
        {i18n('stats_exceptions_empty')}
      </Typography>
    );
  }

  /**
   * The series colour for an error code in the current theme mode; codes without their own
   * slot share the neutral "Other" colour.
   * @param code - The error code to colour.
   * @returns A CSS colour.
   * @source
   */
  const colorOf = (code: SupplierErrorCode): string => {
    const slot = COLORED_CODES.indexOf(code);
    return (slot === -1 ? OTHER_COLOR : SERIES_COLORS[slot])[mode];
  };

  const supplierNames = rows.map((row) => row.supplier);
  const shownSuppliers = supplierNames.filter((name) => !hiddenSuppliers.has(name));
  const shownCodes = presentCodes.filter((code) => !hiddenCodes.has(code));
  // Rows keep their order by overall total, so a supplier doesn't jump around as types toggle.
  const shownRows = rows
    .filter((row) => !hiddenSuppliers.has(row.supplier))
    .filter((row) => sumCounts(row, shownCodes) > 0);

  const coloredShown = shownCodes.filter((code) => COLORED_CODES.includes(code));
  const otherShown = shownCodes.filter((code) => !COLORED_CODES.includes(code));
  const series = coloredShown.map((code) => ({
    id: String(code),
    label: exceptionLabel(code),
    color: colorOf(code),
    stack: 'exceptions',
    data: shownRows.map((row) => row.counts[code] ?? 0),
  }));
  if (otherShown.length > 0) {
    series.push({
      id: 'other',
      label:
        otherShown.length === 1 ? exceptionLabel(otherShown[0]) : i18n('stats_exception_other'),
      color: OTHER_COLOR[mode],
      stack: 'exceptions',
      data: shownRows.map((row) => sumCounts(row, otherShown)),
    });
  }

  const columns: GridColDef[] = [
    { field: 'supplier', headerName: i18n('stats_col_supplier'), flex: 1, minWidth: 130 },
    ...presentCodes.map(
      (code): GridColDef => ({
        field: code,
        headerName: exceptionLabel(code),
        type: 'number',
        minWidth: 90,
      }),
    ),
    { field: 'total', headerName: i18n('stats_col_total'), type: 'number', width: 80 },
  ];
  const gridRows = shownRows.map((row) => ({
    id: row.supplier,
    supplier: row.supplier,
    ...Object.fromEntries(presentCodes.map((code) => [code, row.counts[code] ?? 0])),
    total: sumCounts(row, shownCodes),
  }));
  const columnVisibility = Object.fromEntries(
    presentCodes.map((code) => [code, !hiddenCodes.has(code)]),
  );

  return (
    <Box className={styles['stats-panel__exceptions']}>
      <Box
        className={styles['stats-panel__exception-chips']}
        role="group"
        aria-label={i18n('stats_exceptions_filter_types')}
      >
        {presentCodes.map((code) => {
          const shown = !hiddenCodes.has(code);
          return (
            <Chip
              key={code}
              size="small"
              label={exceptionLabel(code)}
              variant={shown ? 'filled' : 'outlined'}
              aria-pressed={shown}
              onClick={() => setHiddenCodes((current) => toggled(current, code))}
              icon={
                <Box
                  component="span"
                  className={styles['stats-panel__legend-dot']}
                  style={{ backgroundColor: colorOf(code), opacity: shown ? 1 : 0.35 }}
                />
              }
            />
          );
        })}
      </Box>

      <Box className={styles['stats-panel__exception-suppliers']}>
        <Autocomplete
          multiple
          size="small"
          disableCloseOnSelect
          limitTags={3}
          options={supplierNames}
          value={shownSuppliers}
          onChange={(_event, selected) =>
            setHiddenSuppliers(new Set(supplierNames.filter((name) => !selected.includes(name))))
          }
          renderOption={({ key, ...optionProps }, option, { selected }) => (
            <li key={key} {...optionProps}>
              <Checkbox size="small" checked={selected} />
              {option}
            </li>
          )}
          renderInput={(params) => (
            <TextField {...params} label={i18n('stats_exceptions_filter_suppliers')} />
          )}
          className={styles['stats-panel__exception-supplier-picker']}
        />
        <Button size="small" onClick={() => setHiddenSuppliers(new Set())}>
          {i18n('stats_exceptions_select_all')}
        </Button>
        <Button size="small" onClick={() => setHiddenSuppliers(new Set(supplierNames))}>
          {i18n('stats_exceptions_clear')}
        </Button>
      </Box>

      {shownRows.length === 0 ? (
        <Typography variant="body2" color="text.secondary" className={styles['stats-panel__empty']}>
          {i18n('stats_exceptions_none_selected')}
        </Typography>
      ) : (
        <>
          <BarChart
            layout="horizontal"
            height={shownRows.length * BAR_ROW_HEIGHT + CHART_PADDING}
            series={series}
            yAxis={[{ scaleType: 'band', data: shownRows.map((row) => row.supplier), width: 130 }]}
            xAxis={[{ tickMinStep: 1 }]}
            grid={{ vertical: true }}
            borderRadius={4}
            hideLegend
          />
          <div className={styles['stats-panel__table-container']}>
            <DataGrid
              rows={gridRows}
              columns={columns}
              columnVisibilityModel={columnVisibility}
              density="compact"
              disableColumnMenu
              hideFooter={gridRows.length <= 25}
              initialState={{ sorting: { sortModel: [{ field: 'total', sort: 'desc' }] } }}
              className={styles['stats-panel__table']}
            />
          </div>
        </>
      )}
    </Box>
  );
}
