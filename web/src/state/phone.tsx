import { createContext, useContext } from 'react';

/** The phone element. Sheets render into it so they sit above the scrolling screen. */
export const PhoneRootContext = createContext<HTMLElement | null>(null);
export const usePhoneRoot = (): HTMLElement | null => useContext(PhoneRootContext);
