import { useCallback, useEffect, useState } from 'react';
import { useApi } from '../api/context';
import type { HubApi } from '../api';

export interface LoadState<T> {
  data: T | null; loading: boolean; error: string | null; reload: () => void; setData: (d: T) => void;
}

/** Loads data from the API when a screen opens. Re-runs when `deps` change or `reload()` is called. */
export function useLoad<T>(fn: (api: HubApi) => Promise<T>, deps: unknown[] = []): LoadState<T> {
  const api = useApi();
  const [s, setS] = useState<{ data: T | null; loading: boolean; error: string | null }>({ data: null, loading: true, error: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setS((p) => ({ ...p, loading: true, error: null }));
    fn(api).then(
      (data) => { if (live) setS({ data, loading: false, error: null }); },
      (e: unknown) => { if (live) setS({ data: null, loading: false, error: e instanceof Error ? e.message : 'Something went wrong' }); },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, tick, ...deps]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setData = useCallback((data: T) => setS((p) => ({ ...p, data })), []);
  return { ...s, reload, setData };
}
