import { create } from 'zustand'

/** The switches turned on at sc://flags. Most are only read as scTerra starts; the new sidebar and topbar follow them at once. */
export const useFlags = create<{ on: readonly string[] }>(() => ({ on: [] }))

export const useFlag = (id: string): boolean => useFlags((s) => s.on.includes(id))
