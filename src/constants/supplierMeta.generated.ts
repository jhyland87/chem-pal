/**
 * GENERATED FILE — DO NOT EDIT.
 *
 * Written by `tools/generate-supplier-meta.js` (`pnpm run generate`) from the `static`
 * fields of the supplier classes, which remain the single source of truth. Change a
 * supplier's name, country, shipping scope or `shipsTo` on its class and regenerate;
 * `src/suppliers/__tests__/supplierMeta.test.ts` fails if this file drifts.
 *
 * Its reason to exist is bundle size: the UI needs supplier metadata at mount, and
 * reading it off the classes would pull the whole supplier layer into the popup's
 * startup bundle. See `src/constants/supplierMeta.ts` for the accessors.
 *
 * @module supplierMetaGenerated
 * @category Constants
 * @group Suppliers
 * @source
 */
import type { SupplierMetaEntry } from './supplierMeta';

/**
 * Display and shipping metadata for every live supplier, keyed by class name, in the
 * order `src/suppliers/index.ts` exports them.
 * @category Constants
 * @group Suppliers
 * @source
 */
export const SUPPLIER_META: Readonly<Record<SupplierClassName, SupplierMetaEntry>> = {
  SupplierAladdinSci: {
    displayName: 'AladdinSci',
    country: 'US',
    shipping: 'worldwide',
  },
  SupplierAlboChemicals: {
    displayName: 'Albo Chemicals',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierAlchemieLabs: {
    displayName: 'Alchemie Labs',
    country: 'US',
    shipping: 'domestic',
  },
  SupplierAllianceChemical: {
    displayName: 'Alliance Chemical',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierAmarisChemicalSolutions: {
    displayName: 'Amaris Chemical Solutions',
    country: 'US',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierAmbeed: {
    displayName: 'Ambeed',
    country: 'CN',
    shipping: 'international',
    shipsTo: [
      'AR',
      'BR',
      'CA',
      'MX',
      'US',
      'AT',
      'BE',
      'BG',
      'HR',
      'CY',
      'CZ',
      'DK',
      'EE',
      'FI',
      'FR',
      'DE',
      'GR',
      'HU',
      'IE',
      'IT',
      'LV',
      'LI',
      'LT',
      'LU',
      'MT',
      'NL',
      'NO',
      'PL',
      'PT',
      'RO',
      'SK',
      'SI',
      'ES',
      'SE',
      'CH',
      'TR',
      'GB',
      'AU',
      'CN',
      'IN',
      'ID',
      'JP',
      'KR',
      'MY',
      'NZ',
      'PH',
      'SG',
      'TH',
      'VN',
      'EG',
      'IL',
    ],
    supportsPriceAlerts: true,
  },
  SupplierArtcraftChemicals: {
    displayName: 'ArtCraft Chemicals',
    country: 'US',
    shipping: 'international',
    shipsTo: ['US', 'CA'],
    supportsPriceAlerts: true,
  },
  SupplierAsesChem: {
    displayName: 'AsesChem',
    country: 'IN',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierAsisScientific: {
    displayName: 'ASIS Scientific',
    country: 'AU',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierAusChemSource: {
    displayName: 'Aus Chem Source',
    country: 'AU',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierBioFuranChem: {
    displayName: 'BioFuran Chem',
    country: 'US',
    shipping: 'international',
  },
  SupplierBiomus: {
    displayName: 'Biomus',
    country: 'PL',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierBonnymans: {
    displayName: 'Bonnymans',
    country: 'GB',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierBVV: {
    displayName: 'BVV',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierCarolina: {
    displayName: 'Carolina',
    country: 'US',
    shipping: 'domestic',
  },
  SupplierCarolinaChemical: {
    displayName: 'Carolina Chemical',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierChemicalShop: {
    displayName: 'ChemicalShop',
    country: 'AU',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierChemiekontor: {
    displayName: 'Chemiekontor',
    country: 'DE',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierChemMarkt: {
    displayName: 'ChemMarkt',
    country: 'PL',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierChemsavers: {
    displayName: 'Chemsavers',
    country: 'US',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierConsolidatedChemical: {
    displayName: 'Consolidated Chemical & Solvents',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierCqConcepts: {
    displayName: 'CQ Concepts',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierDailyBioUSA: {
    displayName: 'Daily Bio USA',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierDiyChemicals: {
    displayName: 'DIY Chemicals',
    country: 'US',
    shipping: 'domestic',
  },
  SupplierDudaDiesel: {
    displayName: 'Duda Diesel',
    country: 'US',
    shipping: 'international',
    shipsTo: ['US', 'CA'],
    supportsPriceAlerts: true,
  },
  SupplierDutchChems: {
    displayName: 'DutchChems',
    country: 'NL',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierFichema: {
    displayName: 'Fichema',
    country: 'CZ',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierFischar: {
    displayName: 'Fischar',
    country: 'DE',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierFtfScientific: {
    displayName: 'FTF Scientific',
    country: 'US',
    shipping: 'worldwide',
  },
  SupplierGoldAndSilverTesting: {
    displayName: 'Gold and Silver Testing',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierHimedia: {
    displayName: 'Himedia',
    country: 'IN',
    shipping: 'international',
  },
  SupplierHomeScienceTools: {
    displayName: 'Home Science Tools',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierHyperFuels: {
    displayName: 'HyperFuels',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierInnovatingScience: {
    displayName: 'Innovating Science',
    country: 'US',
    shipping: 'international',
  },
  SupplierLaballey: {
    displayName: 'Laballey',
    country: 'US',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierLabChem: {
    displayName: 'LabChem',
    country: 'DE',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierLaboratoriumDiscounter: {
    displayName: 'Laboratorium Discounter',
    country: 'NL',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierLabProServices: {
    displayName: 'LabPro Services',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierLabStuff: {
    displayName: 'LabStuff',
    country: 'NL',
    shipping: 'international',
  },
  SupplierLabSupply: {
    displayName: 'Lab Supply',
    country: 'AU',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierLeroChem: {
    displayName: 'LeroChem',
    country: 'LT',
    shipping: 'international',
  },
  SupplierLibertySci: {
    displayName: 'LibertySci',
    country: 'US',
    shipping: 'worldwide',
    supportsPriceAlerts: true,
  },
  SupplierLiMac: {
    displayName: 'LiMac',
    country: 'LV',
    shipping: 'worldwide',
  },
  SupplierLoudwolf: {
    displayName: 'Loudwolf',
    country: 'US',
    shipping: 'worldwide',
  },
  SupplierMacklin: {
    displayName: 'Macklin',
    country: 'CN',
    shipping: 'worldwide',
    supportsPriceAlerts: true,
  },
  SupplierMistral: {
    displayName: 'Mistral',
    country: 'GB',
    shipping: 'international',
    shipsTo: ['GB', 'IE', 'IM'],
    supportsPriceAlerts: true,
  },
  SupplierOnyxmet: {
    displayName: 'Onyxmet',
    country: 'CA',
    shipping: 'international',
  },
  SupplierOrbitNaturalProductDerivatives: {
    displayName: 'Orbit Natural Product Derivatives',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierS3Chemicals: {
    displayName: 'S3 Chemicals',
    country: 'DE',
    shipping: 'international',
  },
  SupplierScienceLab: {
    displayName: 'ScienceLab',
    country: 'US',
    shipping: 'domestic',
  },
  SupplierSeattlePotterySupply: {
    displayName: 'Seattle Pottery Supply',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierSkylighter: {
    displayName: 'Skylighter',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierStellarChemical: {
    displayName: 'Stellar Chemical',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierSynthetika: {
    displayName: 'Synthetika',
    country: 'PL',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierTheLabStockroom: {
    displayName: 'The Lab Stockroom',
    country: 'US',
    shipping: 'international',
    supportsPriceAlerts: true,
  },
  SupplierUnitedNuclear: {
    displayName: 'United Nuclear',
    country: 'US',
    shipping: 'domestic',
    supportsPriceAlerts: true,
  },
  SupplierVWR: {
    displayName: 'VWR',
    country: 'US',
    shipping: 'worldwide',
    supportsPriceAlerts: true,
  },
  SupplierWarchem: {
    displayName: 'Warchem',
    country: 'PL',
    shipping: 'domestic',
  },
};
