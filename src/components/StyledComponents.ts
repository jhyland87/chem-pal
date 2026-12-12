import {
  AccordionDetails,
  AccordionSummary,
  Box,
  IconButton,
  ListItem,
  ListItemText,
  Paper,
  Select,
  TextField,
  Tooltip,
  type TooltipProps,
  Typography,
} from '@mui/material';
import Link from '@mui/material/Link';
import { alpha, lighten, styled } from '@mui/material/styles';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import { createElement } from 'react';
import { designTokens } from '../themes';

// === ERROR BOUNDARY ===

// "Report" button shown under the crash fallback. The ErrorBoundary renders above the app's
// ThemeProvider, so this uses no theme values (MUI's `styled` falls back to its default theme and
// these are plain CSS), and it inherits the page's font and colour instead.
export const ErrorReportButton = styled('button')({
  display: 'block',
  margin: '8px auto',
  padding: '6px 14px',
  font: 'inherit',
  cursor: 'pointer',
  borderRadius: 6,
  border: '1px solid currentColor',
  background: 'transparent',
  color: 'inherit',
});

// === STATUS BAR ===

// Fixed bottom-left status bar (e.g. URL preview on link hover)
export const StatusBarContainer = styled(Box)(({ theme }) => ({
  color: theme.palette.text.secondary,
  backgroundColor:
    theme.palette.mode === 'dark' ? 'rgba(30, 30, 30, 0.85)' : 'rgba(240, 240, 240, 0.85)',
  border: `1px solid ${theme.palette.divider}`,
  borderBottom: 'none',
  borderLeft: 'none',
  backdropFilter: 'blur(4px)',
}));

// === SEARCH PAGE COMPONENTS ===

// Main container with dynamic background gradient
export const SearchContainer = styled(Box)(({ theme }) => ({
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  padding: theme.spacing(2),
  width: process.env.NODE_ENV !== 'production' ? '100vw' : '100%',
  maxWidth: '100%',
  margin: '0 auto',
}));

// Search field with dynamic theming and colors
export const SearchField = styled(TextField)(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  boxShadow: designTokens.shadows.medium,
  border: `1px solid ${theme.palette.grey[300]}`,

  '&:focus-within': {
    boxShadow: designTokens.shadows.high,
    border: `1px solid ${theme.palette.primary.main}40`,
  },

  '& .MuiOutlinedInput-root': {
    backgroundColor: theme.palette.background.paper,
    '& fieldset': {
      border: 'none',
    },
    '&:hover fieldset': {
      border: 'none',
    },
    '&.Mui-focused fieldset': {
      border: 'none',
    },
  },
  '& .MuiInputBase-input': {
    color: theme.palette.text.primary,
  },
}));

// Search button with dynamic theming
export const SearchButton = styled(IconButton)(({ theme }) => ({
  color: theme.palette.text.primary,
  backgroundColor: 'transparent',
  transition: '0.3s cubic-bezier(0.4, 0, 0.2, 1)',
  '&:hover': {
    backgroundColor: theme.palette.action.hover,
  },
  '&:disabled': {
    color: theme.palette.text.disabled,
  },
}));

/**
 * Fixed tray anchored to the bottom-left corner that lays out any status badges
 * side by side. Individual badges are plain chips with no positioning of their
 * own, so adding or removing one reflows the row automatically instead of
 * stacking them on top of each other.
 */
export const BadgeTray = styled(Box)({
  position: 'fixed',
  bottom: 0,
  left: 0,
  zIndex: 9999,
  display: 'flex',
  alignItems: 'flex-end',
  gap: '4px',
  pointerEvents: 'none',
  // The leftmost badge hugs the corner; the rest keep both top corners rounded.
  '& > *:first-of-type': {
    borderTopLeftRadius: 0,
  },
});

/** Shared chrome for the corner status badges; colored per variant below. */
const badgeBase = {
  padding: '4px 8px',
  borderRadius: '4px 4px 0px 0px',
  fontSize: '0.65rem',
  fontWeight: 500,
  backdropFilter: 'blur(4px)',
  boxShadow: '0 1px 4px rgba(0, 0, 0, 0.2)',
  width: 'fit-content',
  height: 'fit-content',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  whiteSpace: 'nowrap',
  userSelect: 'none',
  pointerEvents: 'none',
} as const;

/** Red "DEV BUILD" badge. Render inside a `BadgeTray`. */
export const DevBadge = styled(Box)(({ theme }) => ({
  ...badgeBase,
  backgroundColor: `${theme.palette.error.main}90`, // 90% opacity
  color: theme.palette.error.dark,
  border: `1px solid ${theme.palette.error.main}99`, // 60% opacity border
}));

/** Yellow "ADVANCED MODE" badge. Render inside a `BadgeTray`. */
export const AdvancedModeBadge = styled(Box)(({ theme }) => ({
  ...badgeBase,
  backgroundColor: `${theme.palette.warning.main}90`,
  color: theme.palette.warning.dark,
  border: `1px solid ${theme.palette.warning.main}99`,
}));

/** Blue "TRANSLATOR MODE" badge. Render inside a `BadgeTray`. */
export const TranslatorModeBadge = styled(Box)(({ theme }) => ({
  ...badgeBase,
  backgroundColor: `${theme.palette.info.main}90`,
  color: theme.palette.info.dark,
  border: `1px solid ${theme.palette.info.main}99`,
}));

// Menu button with theme colors and positioning
export const MenuButton = styled(IconButton)(({ theme }) => ({
  position: 'absolute',
  top: '16px',
  right: '16px',
  zIndex: 10,
  backgroundColor: theme.palette.background.paper,
  boxShadow: designTokens.shadows.low,
  color: theme.palette.text.primary,
  transition: '0.3s cubic-bezier(0.4, 0, 0.2, 1)',
  '&:hover': {
    backgroundColor: theme.palette.grey[100],
    transform: 'translateY(-1px)',
  },
}));

// === DRAWER COMPONENTS ===

// Accordion summary with reduced font size
export const StyledAccordionSummary = styled(AccordionSummary)(() => ({
  '& .MuiAccordionSummary-content': {
    '& .MuiTypography-root': {
      fontSize: '0.85rem',
      fontWeight: 500,
    },
  },
}));

// Accordion details with reduced font size
export const StyledAccordionDetails = styled(AccordionDetails)(() => ({
  '& .MuiTypography-root': {
    fontSize: '0.8rem',
  },
  '& .MuiFormControlLabel-label': {
    fontSize: '0.8rem',
  },
}));

// Accordion details with no padding (for supplier list)
export const StyledAccordionDetailsNoPadding = styled(AccordionDetails)(() => ({
  padding: 0,
  '& .MuiTypography-root': {
    fontSize: '0.8rem',
  },
  '& .MuiFormControlLabel-label': {
    fontSize: '0.8rem',
  },
}));

// Supplier list item with hover effects
export const SupplierListItem = styled(ListItem)(({ theme }) => ({
  paddingLeft: theme.spacing(1),
  paddingRight: theme.spacing(1),
  border: 'none',
  backgroundColor: 'transparent',
  width: '100%',
  textAlign: 'left',
  '&:hover': {
    backgroundColor: theme.palette.action.hover,
  },
}));

// List item text with margin
export const StyledListItemText = styled(ListItemText)(({ theme }) => ({
  marginLeft: theme.spacing(1),
}));

// Typography with margin bottom for settings
export const SettingsTypography = styled(Typography)(({ theme }) => ({
  marginBottom: theme.spacing(1),
}));

// === PAGINATION COMPONENTS ===

// Pagination container
export const PaginationContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '16px',
  borderTop: `1px solid ${theme.palette.divider}`,
  backgroundColor: theme.palette.background.paper,
}));

// Page size selector container
export const PageSizeContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1),
}));

// Page size select
export const PageSizeSelect = styled(Select)(({ theme }) => ({
  minWidth: 80,
  size: 'small',
  '& .MuiSelect-select': {
    padding: theme.spacing(0.5),
  },
}));

// Navigation buttons container
export const NavigationContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: theme.spacing(1),
}));

// Column menu item container
export const ColumnMenuItemContainer = styled(Box)(({ theme }) => ({
  paddingLeft: theme.spacing(2),
  paddingRight: theme.spacing(2),
  paddingTop: 0,
  paddingBottom: 0,
}));

// Filter icon button with conditional styling
export const FilterIconButton = styled(IconButton, {
  shouldForwardProp: (prop) =>
    prop !== 'isActive' && prop !== 'activeColor' && prop !== 'textColor',
})<{
  isActive: boolean;
  activeColor: string;
  textColor: string;
}>(({ isActive, activeColor, textColor }) => ({
  color: isActive ? activeColor : textColor,
  backgroundColor: isActive ? `${activeColor}15` : 'transparent',
}));

// Settings icon with color
export const ColoredIconButton = styled(IconButton, {
  shouldForwardProp: (prop) => prop !== 'iconColor',
})<{ iconColor: string }>(({ iconColor }) => ({
  '& .MuiSvgIcon-root': {
    color: iconColor,
  },
}));

// Back button with themed color
export const BackIconButton = styled(IconButton, {
  shouldForwardProp: (prop) => prop !== 'iconColor',
})<{ iconColor: string }>(({ iconColor }) => ({
  '& .MuiSvgIcon-root': {
    color: iconColor,
  },
}));

// Back button with theme color
export const BackButton = styled(IconButton)(({ theme }) => ({
  color: theme.palette.text.primary,
}));

// Subtle label showing the most recently executed search query, displayed
// in the results panel header next to the back button.
export const SearchedQueryLabel = styled(Typography)(({ theme }) => ({
  marginLeft: theme.spacing(1),
  fontSize: '0.85rem',
  fontWeight: 400,
  color: theme.palette.text.secondary,
  fontStyle: 'italic',
  maxWidth: 240,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
}));

// === TABLE CELL COMPONENTS ===
export const StyledTableCell = styled(TableCell)(() => ({
  padding: '2px 0 0 0',
}));

// Single-line ellipsis wrapper for body-cell text. The caller supplies an
// inline maxWidth (the measured column width) so the text fills the column and
// truncates overflow with "…"; the full value is exposed via a title tooltip.
export const TruncatedCellText = styled('span')({
  display: 'block',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

// Empty state cell
export const EmptyStateCell = styled(StyledTableCell)(({ theme }) => ({
  whiteSpace: 'pre-wrap',
  fontFamily: 'monospace',
  textAlign: 'center',
  paddingTop: theme.spacing(4),
  paddingBottom: theme.spacing(4),
  color: theme.palette.text.secondary,
  fontStyle: 'italic',
}));

// Table header cell with sorting
export const SortableTableHeaderCell = styled(StyledTableCell, {
  shouldForwardProp: (prop) => prop !== 'canSort' && prop !== 'cellWidth',
})<{
  canSort: boolean;
  cellWidth: number;
}>(({ theme, canSort, cellWidth }) => ({
  fontWeight: 600,
  cursor: canSort ? 'pointer' : 'default',
  width: `${cellWidth}px`,
  minWidth: `${cellWidth}px`,
  maxWidth: `${cellWidth}px`,
  backgroundColor: theme.palette.background.paper,
}));

// Filter cell with fixed sizing. Minimal padding — the filter components
// supply their own right-margin for breathing room between cells.
export const FilterTableCell = styled(StyledTableCell, {
  shouldForwardProp: (prop) => prop !== 'cellWidth',
})<{ cellWidth: number }>(({ theme, cellWidth }) => ({
  padding: '2px 0',
  width: `${cellWidth}px`,
  minWidth: `${cellWidth}px`,
  maxWidth: `${cellWidth}px`,
  backgroundColor: theme.palette.background.paper,
}));

// Filter text field
export const FilterTextField = styled(TextField)(() => ({
  width: '100%',
  '& .MuiOutlinedInput-root': {
    height: '28px',
    fontSize: '0.65rem',
  },
  '& .MuiOutlinedInput-input': {
    padding: '4px 8px',
  },
}));

// === SEARCH FORM COMPONENTS ===

export const SearchFormPaper = styled('form')(({ theme }) => ({
  padding: '2px 4px',
  display: 'flex',
  alignItems: 'center',
  width: '100%',
  boxShadow: theme.shadows[2],
  backgroundColor: theme.palette.background.paper,
  borderRadius: theme.spacing(1),
}));

export const SearchFormInput = styled(TextField)(({ theme }) => ({
  marginLeft: theme.spacing(2),
  flex: 1,
  '& .MuiOutlinedInput-root': {
    '& fieldset': {
      border: 'none',
    },
    '&:hover fieldset': {
      border: 'none',
    },
    '&.Mui-focused fieldset': {
      border: 'none',
    },
  },
  '& .MuiInputBase-input': {
    fontSize: '1.15rem',
  },
}));

export const SearchFormDivider = styled(Box)(({ theme }) => ({
  height: 28,
  margin: theme.spacing(0.5),
  borderLeft: `1px solid ${theme.palette.divider}`,
}));

export const AppMainBox = styled(Box)(({ theme }) => ({
  backgroundColor: theme.palette.background.default,
  width: '100%',
}));

export const StyledTableRow = styled(TableRow)(() => ({
  // default styles for all table rows
}));

// Sub-row styling — a subtle darker grey so variant rows are visibly distinct
// from their parent in both light and dark themes.
// Title-cell indentation is applied separately in TableColumns.
export const SubRowTableRow = styled(StyledTableRow, {
  shouldForwardProp: (prop) => prop !== 'isSubRow',
})<{ isSubRow: boolean }>(({ theme, isSubRow }) => ({
  // Subtle primary-tinted hover with a quick fade both ways. `&&` outranks
  // StyledTable's row background and the theme's slower hover transition.
  transition: 'background-color 70ms ease-out',
  '&&:hover': {
    transition: 'background-color 70ms ease-out',
    backgroundColor: alpha(
      theme.palette.primary.main,
      theme.palette.mode === 'light' ? 0.08 : 0.16,
    ),
  },
  ...(isSubRow && {
    '& > td, & > th': {
      backgroundColor: theme.palette.mode === 'light' ? '#f3f3f3' : '#252525',
    },
    '&:hover > td, &:hover > th': {
      backgroundColor: theme.palette.action.hover,
    },
  }),
}));

// === PRODUCT DETAIL PANEL (expanded sub-component) ===

// Fixed image footprint so every product photo / structure depiction renders at
// the same size regardless of its native dimensions.
const DETAIL_IMAGE_SIZE = 110;

// The full-width cell hosting the expanded detail panel. Zero padding — the
// panel container supplies its own spacing.
export const ProductDetailPanelCell = styled(StyledTableCell)(() => ({
  padding: 0,
}));

// The image sits on the left; everything else (description, details, variants)
// flows in the content area to its right and never overlaps the image.
export const ProductDetailPanelContainer = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'flex-start',
  gap: theme.spacing(2),
  padding: theme.spacing(1.5, 2),
  backgroundColor: theme.palette.mode === 'light' ? '#f3f3f3' : '#252525',
}));

// Fixed-size box centering the thumbnail; the nested img is scaled to fit.
// Positioning context for the hover nav arrows overlaid on the image.
export const ProductDetailImageBox = styled('div')(({ theme }) => ({
  position: 'relative',
  width: DETAIL_IMAGE_SIZE,
  height: DETAIL_IMAGE_SIZE,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  borderRadius: theme.shape?.borderRadius ?? 4,
  overflow: 'hidden',
  backgroundColor: theme.palette.background.paper,
  '& img': {
    maxWidth: '100%',
    maxHeight: '100%',
    objectFit: 'contain',
  },
  // Reveal the arrows only while hovering the image.
  '&:hover .image-nav': {
    opacity: 1,
  },
}));

// Semi-transparent prev/next arrow overlaid on the left/right edge of the image.
// Hidden until the image box is hovered (or the button is keyboard-focused).
export const ProductImageNavButton = styled('button')(({ theme }) => ({
  position: 'absolute',
  top: '50%',
  transform: 'translateY(-50%)',
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 24,
  height: 24,
  padding: 0,
  border: 'none',
  borderRadius: '50%',
  cursor: 'pointer',
  color: '#fff',
  backgroundColor: 'rgba(0, 0, 0, 0.4)',
  opacity: 0,
  transition: 'opacity 120ms ease, background-color 120ms ease',
  '&:hover': {
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  '&:focus-visible': {
    opacity: 1,
    outline: `2px solid ${theme.palette.primary.main}`,
  },
  '&.prev': {
    left: theme.spacing(0.5),
  },
  '&.next': {
    right: theme.spacing(0.5),
  },
}));

// Left column holding the image and, beneath it, the SDS/TDS/COA doc links.
export const ProductDetailImageColumn = styled('div')(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: theme.spacing(1),
  flexShrink: 0,
}));

// Clickable wrapper around the carousel thumbnail that opens the image-gallery
// modal. A real button (not an anchor) so Enter/Space activate it and it takes
// focus; fills the image box and scales the nested img to fit.
export const ProductImageTrigger = styled('button')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '100%',
  height: '100%',
  padding: 0,
  border: 'none',
  background: 'transparent',
  cursor: 'pointer',
  '& img': {
    maxWidth: '100%',
    maxHeight: '100%',
    objectFit: 'contain',
  },
  '&:focus-visible': {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: 2,
  },
}));

// Centered modal surface for the image gallery, sized to the viewport so the
// enlarged image and thumbnail strip stack without overflowing the screen.
export const ProductImageModalBox = styled(Box)(({ theme }) => ({
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  outline: 'none',
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(1.5),
  width: 'min(760px, 92vw)',
  maxHeight: '90vh',
  padding: theme.spacing(2),
  borderRadius: Number(theme.shape.borderRadius) * 2,
  backgroundColor: theme.palette.background.paper,
  color: theme.palette.text.primary,
  boxShadow: theme.shadows[24],
  overflow: 'hidden',
}));

// Header row of the gallery modal: the title on the left, close button on the right.
export const ProductImageModalHeader = styled('div')({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
});

// Small icon button that closes the gallery modal.
export const ProductImageModalClose = styled('button')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 32,
  height: 32,
  padding: 0,
  border: 'none',
  borderRadius: '50%',
  cursor: 'pointer',
  color: 'inherit',
  background: 'transparent',
  transition: 'background-color 120ms ease',
  '&:hover': {
    backgroundColor: theme.palette.action.hover,
  },
  '&:focus-visible': {
    outline: `2px solid ${theme.palette.primary.main}`,
  },
}));

// The enlarged-image area of the gallery modal, a positioning context for the
// overlaid prev/next arrows. The image scales to fit within the viewport height.
export const ProductImageModalStage = styled('div')({
  position: 'relative',
  flex: 1,
  minHeight: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  '& img': {
    maxWidth: '100%',
    maxHeight: '62vh',
    objectFit: 'contain',
  },
});

// Prev/next arrow overlaid on the enlarged image. Like ProductImageNavButton but
// always visible (the modal isn't hover-driven) and larger for a bigger target.
export const ProductImageModalNavButton = styled('button')(({ theme }) => ({
  position: 'absolute',
  top: '50%',
  transform: 'translateY(-50%)',
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 40,
  height: 40,
  padding: 0,
  border: 'none',
  borderRadius: '50%',
  cursor: 'pointer',
  color: '#fff',
  backgroundColor: 'rgba(0, 0, 0, 0.45)',
  transition: 'background-color 120ms ease',
  '&:hover': {
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  '&:focus-visible': {
    outline: `2px solid ${theme.palette.primary.main}`,
  },
  '&.prev': {
    left: theme.spacing(1),
  },
  '&.next': {
    right: theme.spacing(1),
  },
}));

// Horizontal, scrollable row of thumbnails beneath the enlarged image.
export const ProductImageThumbStrip = styled('div')(({ theme }) => ({
  display: 'flex',
  gap: theme.spacing(1),
  padding: theme.spacing(0.5),
  overflowX: 'auto',
  flexShrink: 0,
  scrollSnapType: 'x proximity',
}));

// A single gallery thumbnail button; the active one gets a primary-colored border.
export const ProductImageThumb = styled('button')(({ theme }) => ({
  flexShrink: 0,
  width: 56,
  height: 56,
  padding: 0,
  cursor: 'pointer',
  overflow: 'hidden',
  scrollSnapAlign: 'start',
  background: 'transparent',
  borderRadius: theme.shape?.borderRadius ?? 4,
  border: '2px solid transparent',
  transition: 'border-color 120ms ease',
  '& img': {
    width: '100%',
    height: '100%',
    objectFit: 'contain',
  },
  '&.active': {
    borderColor: theme.palette.primary.main,
  },
  '&:focus-visible': {
    outline: `2px solid ${theme.palette.primary.main}`,
    outlineOffset: 1,
  },
}));

// Row of document icon links (SDS / TDS / COA) shown under the image.
export const ProductDetailDocLinks = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: theme.spacing(1.5),
}));

// Content area right of the image: fills the remaining width (popup or full
// browser tab), stacking the description above the details/variants body.
export const ProductDetailContent = styled('div')(({ theme }) => ({
  flex: 1,
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing(1.5),
}));

// The description spans the full content width so long copy gets extra room
// instead of being squeezed into a narrow column.
export const ProductDetailDescription = styled('div')(({ theme }) => ({
  fontSize: '0.8rem',
  lineHeight: 1.5,
  '& > .detail-value': {
    color: theme.palette.text.primary,
    overflowWrap: 'anywhere',
  },
}));

// Advisory band above the description: this supplier ships more freely from a marketplace
// storefront than from their own site. A styled div rather than a MUI Alert — Alert is reserved
// here for the bottom-of-screen snackbars (PromptSnackbar, MigrationPrompt).
export const ProductDetailStoreNotice = styled('div')(({ theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'baseline',
  // Shrink to the text instead of stretching the full content width — in the browser tab that
  // would leave a mostly-empty band running the width of the table. maxWidth keeps it wrapping
  // inside the 400px popup, where the content column is only ~240px wide.
  alignSelf: 'flex-start',
  maxWidth: '100%',
  gap: theme.spacing(1),
  fontSize: '0.8rem',
  lineHeight: 1.5,
  padding: theme.spacing(0.75, 1),
  borderRadius: theme.shape.borderRadius,
  borderLeft: `3px solid ${theme.palette.info.main}`,
  backgroundColor:
    theme.palette.mode === 'light' ? 'rgba(41, 182, 246, 0.08)' : 'rgba(41, 182, 246, 0.12)',
  '& > .store-links': {
    display: 'inline-flex',
    flexWrap: 'wrap',
    gap: theme.spacing(1.5),
  },
}));

// Inline "[more]" / "[less]" toggle for a truncated product description.
export const DescriptionToggleLink = styled('span')(({ theme }) => ({
  color: theme.palette.primary.main,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  userSelect: 'none',
  marginLeft: theme.spacing(0.5),
  '&:hover': { textDecoration: 'underline' },
}));

// Details + variants sit side by side when there's room and stack when narrow,
// so the panel auto-adapts between the popup and the wider browser tab.
export const ProductDetailBody = styled('div')(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: theme.spacing(2),
}));

// minWidth:0 lets long identifiers wrap inside the cell instead of forcing the
// grid columns wider (which would break the layout).
export const ProductDetailFieldsColumn = styled('div')(() => ({
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
}));

export const ProductDetailVariantsColumn = styled(ProductDetailFieldsColumn)(() => ({}));

// Aligns the variant rows into shared columns: name | price | quantity | trend.
// A single grid (not per-row flex) makes every column line up across rows. The
// grid shrinks to its content (no full-width stretch) so the columns stay
// grouped together instead of the name floating off to the left; names right-
// align against the price and prices use tabular figures.
export const ProductDetailVariantsGrid = styled('div')(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, auto) auto auto auto',
  width: 'fit-content',
  maxWidth: '100%',
  columnGap: theme.spacing(1.5),
  rowGap: 2,
  fontSize: '0.8rem',
  lineHeight: 1.5,
  alignItems: 'baseline',
  // The header spans every column so it centers over the whole table width
  // (names | prices | qty | trend), not just the first column.
  '& > .variant-header': {
    gridColumn: '1 / -1',
    textAlign: 'center',
    marginBottom: 2,
  },
  '& > .variant-name': {
    color: theme.palette.text.primary,
    minWidth: 0,
    textAlign: 'right',
    overflowWrap: 'anywhere',
  },
  '& > .variant-price': {
    color: theme.palette.text.primary,
    textAlign: 'right',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  '& > .variant-qty': {
    color: theme.palette.text.secondary,
    whiteSpace: 'nowrap',
  },
  '& > .variant-trend': {
    justifySelf: 'start',
    whiteSpace: 'nowrap',
  },
}));

// A single label/value pair. The label is muted and fixed-ish width so values
// line up; the value wraps rather than overflowing.
export const ProductDetailFieldRow = styled('div')(({ theme }) => ({
  display: 'flex',
  gap: theme.spacing(1),
  fontSize: '0.8rem',
  lineHeight: 1.5,
  '& > .detail-label': {
    color: theme.palette.text.secondary,
    fontWeight: 600,
    flexShrink: 0,
    minWidth: 96,
  },
  '& > .detail-value': {
    color: theme.palette.text.primary,
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
}));

// === SEARCH PANEL HOME COMPONENTS ===

export const SearchPanelHomeContainer = styled(SearchContainer)(() => ({
  minHeight: '75vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  position: 'relative',
  paddingTop: '4vh',
}));

// Flex container anchoring the home panel's header icons in the upper-right.
// Renders its children left-to-right so icon order follows DOM order.
export const SearchPanelHomeTopBar = styled('div')(() => ({
  position: 'absolute',
  top: 16,
  right: 16,
  display: 'flex',
  gap: 5,
  zIndex: 2,
}));

export const SearchPanelHomeForwardButton = styled(IconButton, {
  shouldForwardProp: (prop) => prop !== 'isDarkTheme',
})<{ isDarkTheme?: boolean }>(({ theme, isDarkTheme }) => ({
  color: theme.palette.text.primary,
  background: theme.palette.background.paper,
  boxShadow: theme.shadows[1],
  '& .MuiBadge-badge': {
    backgroundColor: isDarkTheme ? '#ffffff' : '#1976d2',
    color: isDarkTheme ? '#000000' : '#ffffff',
    fontSize: '0.65rem',
    minWidth: '16px',
    height: '16px',
  },
}));

export const SearchPanelHomeSettingsButton = styled(IconButton)(({ theme }) => ({
  color: theme.palette.text.primary,
  background: theme.palette.background.paper,
  boxShadow: theme.shadows[1],
}));

export const SearchPanelHomeMaximizeButton = styled(IconButton)(({ theme }) => ({
  color: theme.palette.text.primary,
  background: theme.palette.background.paper,
  boxShadow: theme.shadows[1],
}));

export const StyledTable = styled(Table)(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  borderRadius: `0 0 8px 8px`,
  '& .MuiTableBody-root': {
    backgroundColor: theme.palette.background.paper,
  },
  '& .MuiTableRow-root': {
    backgroundColor: theme.palette.background.paper,
    '&:hover': {
      backgroundColor: theme.palette.action.hover,
    },
  },
}));

export const StyledTableHead = styled(TableHead)(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  borderRadius: 0,
}));

export const StyledTableBody = styled(TableBody)(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  borderRadius: 0,
}));

// === RESULTS TABLE COMPONENTS ===

// Results header container
export const ResultsHeaderContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '8px 16px 0 16px',
  background: theme.palette.background.paper,
  borderTopLeftRadius: theme.shape?.borderRadius ?? 0,
  borderTopRightRadius: theme.shape?.borderRadius ?? 0,
}));

// Results count display
export const ResultsCountDisplay = styled(Typography)(({ theme }) => ({
  fontWeight: 600,
  color: theme.palette.text.primary,
}));

// Global filter text field
export const GlobalFilterTextField = styled(TextField)(({ theme }) => ({
  background: theme.palette.background.default,
  color: theme.palette.text.primary,
  minWidth: 180,
}));

// Styled table with minimum width. `table-layout: fixed` makes every column
// honor its measured/resized header width (instead of stretching to fit cell
// content), so drag-to-resize actually moves the column border and cell text
// wraps or truncates within the width rather than widening the column.
export const SearchResultsTable = styled(StyledTable)(() => ({
  minWidth: 650,
  tableLayout: 'fixed',
}));

// Sticky header cell
export const StickyHeaderCell = styled(SortableTableHeaderCell)(({ theme }) => ({
  position: 'sticky',
  top: 0,
  background: theme.palette.background.paper,
}));

// Header label + sort-arrow row, keeping the arrow inline with the label.
export const HeaderCellContent = styled('span')(() => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1px',
}));

// Fixed-width slot for the sort-direction arrow. Always reserves its width on a
// sortable header so toggling between arrow and no-arrow never shifts the label.
// Deliberately subtle: muted colour, small glyph, reduced opacity.
export const SortIndicator = styled('span')(({ theme }) => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: '14px',
  flexShrink: 0,
  color: theme.palette.text.secondary,
  opacity: 0.6,
  '& svg': {
    fontSize: '14px',
  },
}));

// Error container
export const ErrorContainer = styled(Box)(() => ({
  textAlign: 'center',
  padding: '16px',
  color: '#ef4444',
}));

// Error retry button
export const ErrorRetryButton = styled('button')(() => ({
  marginTop: '8px',
  padding: '8px 16px',
  backgroundColor: '#fef2f2',
  color: '#b91c1c',
  borderRadius: '4px',
  '&:hover': {
    backgroundColor: '#fee2e2',
  },
}));

// === TABLE HEADER COMPONENTS ===

// Column resizer handle
export const ColumnResizer = styled('div', {
  shouldForwardProp: (prop) => prop !== 'isResizing',
})<{ isResizing: boolean }>(({ isResizing }) => ({
  cursor: 'col-resize',
  '&.resizer': {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: '4px',
    backgroundColor: isResizing ? '#1976d2' : 'transparent',
    '&:hover': {
      backgroundColor: '#1976d2',
    },
  },
  '&.isResizing': {
    backgroundColor: '#1976d2',
  },
}));

// Country flag tooltip with consistent styling
export const CountryFlagTooltip = styled(Tooltip)(() => ({
  '& .MuiTooltip-tooltip': {
    margin: '0px',
    fontSize: '0.7em',
  },
}));

// Rich tooltip for a variant's price-history popover: a light card wide enough
// for the sparkline + points table (the theme default caps tooltips at 200px).
//
// The wrapper routes styled()'s className onto the tooltip's `popper` slot. In
// MUI v7 a plain `styled(Tooltip)` puts the class on the anchor child, not the
// portaled popper, so `& .MuiTooltip-tooltip` rules (incl. maxWidth) never apply
// and the box falls back to the 200px theme cap — clipping the points table.
export const PriceHistoryTooltip = styled(({ className, ...props }: TooltipProps) =>
  createElement(Tooltip, { ...props, classes: { popper: className } }),
)(({ theme }) => {
  // Lift the dark surface a notch so the trend colors read clearly against it.
  const surface =
    theme.palette.mode === 'dark'
      ? lighten(theme.palette.background.paper, 0.15)
      : theme.palette.background.paper;
  return {
    '& .MuiTooltip-tooltip': {
      maxWidth: 320,
      backgroundColor: surface,
      color: theme.palette.text.primary,
      textAlign: 'left',
      padding: theme.spacing(1),
      border: `1px solid ${theme.palette.divider}`,
      borderRadius: Number(theme.shape.borderRadius),
      boxShadow: theme.shadows[6],
    },
    '& .MuiTooltip-arrow': {
      color: surface,
    },
  };
});

// === ABOUT MODAL ===

// Theme-aware wrapper for the AboutModal body. Positioning/sizing is handled
// by the `.about-box` class in AboutModal.module.scss.
export const AboutModalBox = styled(Box)(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  color: theme.palette.text.primary,
  borderRadius: Number(theme.shape.borderRadius) * 2,
  boxShadow: theme.shadows[24],
  padding: theme.spacing(4),
}));

// Container for the about modal link buttons.
export const AboutModalLinkContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  gap: theme.spacing(1),
  justifyContent: 'center',
}));

// Link button for the about modal.
export const AboutModalLink = styled(Link)(({ theme }) => ({
  color: theme.palette.text.secondary,
  marginLeft: theme.spacing(1.25),
  marginRight: theme.spacing(1.25),
  '&:hover': {
    color: theme.palette.primary.main,
    backgroundColor: theme.palette.action.hover,
  },
  '&:focus': {
    outline: 'none',
  },
  '&:active': {
    outline: 'none',
  },
  '&:focus-visible': {
    outline: 'none',
  },
}));
// Paper tile for each contributor entry in the AboutModal. Theme-aware for
// typography, color, and padding; the static text alignment lives in the
// AboutModal.module.scss `.about-contributor-link` class.
export const AboutContributorItem = styled(Paper)(({ theme }) => ({
  ...theme.typography.body2,
  padding: theme.spacing(1),
  color: theme.palette.text.secondary,
  flexGrow: 1,
}));
