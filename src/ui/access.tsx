import { createContext, useContext, type ReactNode } from 'react'

/** Whose sheet is on screen: your own (null), or someone else's in your campaign. */
export interface SheetAccess { /** only looking */ readOnly: boolean; /** sections its player hides from you (online/sections.ts) */ hidden: string[] }
export const AccessCtx = createContext<SheetAccess | null>(null)
export const useAccess = () => useContext(AccessCtx)

/** A part of the sheet its player can hide. */
export function Section({ id, children }: { id: string; children: ReactNode }) {
  const a = useAccess()
  return a?.hidden.includes(id) ? <p className="muted small kept">Kept private by the player.</p> : children
}
