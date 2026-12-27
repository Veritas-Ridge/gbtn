"use client";

import { createContext, useContext, type ReactNode } from "react";

// Lets the CRM tabs draw the right set straight away, loading screens included.
// It only decides which links show. Each page still checks access itself.
const IsAdmin = createContext(false);

export function IsAdminProvider({ value, children }: { value: boolean; children: ReactNode }) {
  return <IsAdmin.Provider value={value}>{children}</IsAdmin.Provider>;
}

export const useIsAdmin = () => useContext(IsAdmin);
