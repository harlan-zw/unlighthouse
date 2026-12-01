import { useEffect, useState } from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'

const KEY = 'unlighthouse:theme'

export function readTheme(): ThemePreference {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'system' ? value : 'dark'
  }
  catch {
    return 'dark'
  }
}

function systemDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(theme: ThemePreference): void {
  const dark = theme === 'dark' || (theme === 'system' && systemDark())
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
}

function saveTheme(theme: ThemePreference): void {
  try {
    if (theme === 'dark')
      localStorage.removeItem(KEY)
    else
      localStorage.setItem(KEY, theme)
  }
  catch {}
}

export function useTheme(): [ThemePreference, (theme: ThemePreference) => void] {
  const [theme, setTheme] = useState<ThemePreference>(readTheme)
  useEffect(() => {
    applyTheme(theme)
    saveTheme(theme)
    if (theme !== 'system' || typeof matchMedia !== 'function')
      return
    const query = matchMedia('(prefers-color-scheme: dark)')
    const change = () => applyTheme('system')
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [theme])
  return [theme, setTheme]
}
