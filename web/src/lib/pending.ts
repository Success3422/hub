/** Small values carried between steps of a flow (sign-up phone, selected church). */
export const getPending = (k: string): string => { try { return sessionStorage.getItem('hub.p.' + k) ?? ''; } catch { return ''; } };
export const setPending = (k: string, v: string): void => { try { sessionStorage.setItem('hub.p.' + k, v); } catch { /* ignore */ } };
