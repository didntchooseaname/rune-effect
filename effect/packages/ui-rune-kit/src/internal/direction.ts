import { DirectionProvider } from "../DirectionProvider.ts"

/** The optional read of the nearest `DirectionProvider`, for components whose keys follow it. */
export const directionRead = { provider: { provider: DirectionProvider, optional: true } } as const

export const rightToLeft = (provider: { readonly direction: string } | undefined): boolean => provider?.direction === "rtl"

const swapped: Readonly<Record<string, string>> = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" }

/** The key as a left-to-right layout means it: Left and Right swap when `rtl`. */
export const logicalKey = (key: string, rtl: boolean): string => (rtl ? swapped[key] ?? key : key)
