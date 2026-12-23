import { create } from 'zustand'

/** The switches turned on at sc://flags, which only change as scTerra starts. */
export const useFlags = create<{ on: readonly string[] }>(() => ({ on: [] }))

export const useFlag = (id: string): boolean => useFlags((s) => s.on.includes(id))
