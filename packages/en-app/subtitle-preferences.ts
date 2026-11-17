import type { SubtitlePreference, SubtitlePreferences } from './ports'

export const subtitlePreferenceKey = 'easy-note.subtitle-preference'

export function normalizeSubtitlePreference(value: unknown): SubtitlePreference {
  return value === 'en' || value === 'platform-default' ? value : 'zh-CN'
}

/** Renderer origin-local setting; never read or clear authentication/workspace keys. */
export class LocalStorageSubtitlePreferences implements SubtitlePreferences {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> = window.localStorage) {}

  async load(): Promise<SubtitlePreference> {
    return normalizeSubtitlePreference(this.storage.getItem(subtitlePreferenceKey))
  }

  async save(preference: SubtitlePreference): Promise<void> {
    this.storage.setItem(subtitlePreferenceKey, normalizeSubtitlePreference(preference))
  }
}

export async function loadSubtitlePreference(preferences?: SubtitlePreferences): Promise<SubtitlePreference> {
  try {
    return normalizeSubtitlePreference(await preferences?.load())
  } catch {
    return 'zh-CN'
  }
}
