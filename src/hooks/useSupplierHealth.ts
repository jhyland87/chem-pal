import { CACHE } from '@/constants/common';
import {
  autoDisabledSuppliers,
  isSupplierHealthState,
  loadSupplierHealth,
  type SupplierHealthRecord,
} from '@/helpers/supplierHealth';
import { cstorage, type ChangedListener } from '@/utils/storage';
import { useEffect, useState } from 'react';

/**
 * Tracks which suppliers are switched off automatically because their searches kept
 * failing, and stays current as searches or other pages change the records.
 * @returns The switched-off suppliers' failure records, keyed by class name.
 * @category Hooks
 * @example
 * ```tsx
 * const autoDisabled = useSupplierHealth();
 * // => { SupplierAmbeed: { failures: 3, reason: 'throttled', disabledAt: 1718000000000, ... } }
 * const isOff = 'SupplierAmbeed' in autoDisabled;
 * ```
 * @source
 */
export function useSupplierHealth(): Record<string, SupplierHealthRecord> {
  const [autoDisabled, setAutoDisabled] = useState<Record<string, SupplierHealthRecord>>({});

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const state = await loadSupplierHealth();
      if (!cancelled) setAutoDisabled(autoDisabledSuppliers(state));
    };
    void load();

    const listener: ChangedListener = (changes, areaName) => {
      if (areaName !== 'local' || !(CACHE.SUPPLIER_HEALTH in changes)) return;
      const next: unknown = changes[CACHE.SUPPLIER_HEALTH].newValue;
      const current = isSupplierHealthState(next) && next.version === __APP_VERSION__;
      setAutoDisabled(current ? autoDisabledSuppliers(next) : {});
    };
    cstorage.onChanged.addListener(listener);
    return () => {
      cancelled = true;
      cstorage.onChanged.removeListener(listener);
    };
  }, []);

  return autoDisabled;
}
