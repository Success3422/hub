import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { HubApi } from './index';
import { createHttpApi } from './http';
import { emptyApi } from './empty';
import { API_URL } from '../config';

const ApiContext = createContext<HubApi>(emptyApi);

export function ApiProvider({ children, api }: { children: ReactNode; api?: HubApi }) {
  const value = useMemo(() => api ?? (API_URL ? createHttpApi(API_URL) : emptyApi), [api]);
  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}
export const useApi = (): HubApi => useContext(ApiContext);
