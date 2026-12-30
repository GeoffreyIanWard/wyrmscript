import type { CSSProperties } from 'react'
import type { AppearanceSettings } from '../../../shared/types'

/**
 * The page geometry a window's outermost `.screen` carries, the same in both
 * windows (F-54). Inline custom properties, so the page reflows live while a
 * stepper is held down (F-06).
 */
export function pageGeometry(appearance: AppearanceSettings): CSSProperties {
  return {
    '--measure': `${appearance.measure}ch`,
    '--prose-size': `${appearance.fontSize}px`,
    '--prose-leading': String(appearance.lineHeight)
  } as CSSProperties
}
