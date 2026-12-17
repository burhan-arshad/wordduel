export interface Settings {
  minWordLength: number;
  maxWordLength: number;
  synonymHints: number;
  letterHintEnabled: boolean;
  hintTimeoutSeconds: number;
  keyboardLayout: 'qwerty' | 'alphabetical';
  keyboardSounds: boolean;
  chatEnabled: boolean;
  musicEnabled: boolean;
  leaderboardEnabled: boolean;
  maintenanceMode: boolean;
  nicknameMinLength: number;
  nicknameMaxLength: number;
  blockedNicknameWords: string;
  maxActiveRooms: number;
}

export const DEFAULT_SETTINGS: Settings = {
  minWordLength: 3,
  maxWordLength: 12,
  synonymHints: 2,
  letterHintEnabled: true,
  hintTimeoutSeconds: 60,
  keyboardLayout: 'qwerty',
  keyboardSounds: true,
  chatEnabled: true,
  musicEnabled: true,
  leaderboardEnabled: true,
  maintenanceMode: false,
  nicknameMinLength: 2,
  nicknameMaxLength: 16,
  blockedNicknameWords: '',
  maxActiveRooms: 50,
};

interface Spec {
  prop: keyof Settings;
  key: string;
  type: 'int' | 'bool' | 'enum' | 'text';
  min?: number;
  max?: number;
  options?: string[];
  maxLen?: number;
}

export const SETTING_SPECS: Spec[] = [
  { prop: 'minWordLength', key: 'min_word_length', type: 'int', min: 2, max: 20 },
  { prop: 'maxWordLength', key: 'max_word_length', type: 'int', min: 3, max: 30 },
  { prop: 'synonymHints', key: 'synonym_hints', type: 'int', min: 0, max: 5 },
  { prop: 'letterHintEnabled', key: 'letter_hint_enabled', type: 'bool' },
  { prop: 'hintTimeoutSeconds', key: 'hint_timeout_seconds', type: 'int', min: 10, max: 300 },
  { prop: 'keyboardLayout', key: 'keyboard_layout', type: 'enum', options: ['qwerty', 'alphabetical'] },
  { prop: 'keyboardSounds', key: 'keyboard_sounds', type: 'bool' },
  { prop: 'chatEnabled', key: 'chat_enabled', type: 'bool' },
  { prop: 'musicEnabled', key: 'music_enabled', type: 'bool' },
  { prop: 'leaderboardEnabled', key: 'leaderboard_enabled', type: 'bool' },
  { prop: 'maintenanceMode', key: 'maintenance_mode', type: 'bool' },
  { prop: 'nicknameMinLength', key: 'nickname_min_length', type: 'int', min: 1, max: 10 },
  { prop: 'nicknameMaxLength', key: 'nickname_max_length', type: 'int', min: 3, max: 32 },
  { prop: 'blockedNicknameWords', key: 'blocked_nickname_words', type: 'text', maxLen: 500 },
  { prop: 'maxActiveRooms', key: 'max_active_rooms', type: 'int', min: 1, max: 5000 },
];

export function parseSettings(rows: { key: string; value: string }[]): Settings {
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  for (const s of SETTING_SPECS) {
    const raw = byKey.get(s.key);
    if (raw === undefined) continue;
    if (s.type === 'int') {
      const n = Number(raw);
      if (Number.isInteger(n) && n >= (s.min ?? -Infinity) && n <= (s.max ?? Infinity)) out[s.prop] = n;
    } else if (s.type === 'bool') out[s.prop] = raw === 'true';
    else if (s.type === 'enum') {
      if (s.options!.includes(raw)) out[s.prop] = raw;
    } else out[s.prop] = raw;
  }
  const r = out as unknown as Settings;
  if (r.minWordLength > r.maxWordLength) r.minWordLength = r.maxWordLength;
  if (r.nicknameMinLength > r.nicknameMaxLength) r.nicknameMinLength = r.nicknameMaxLength;
  return r;
}

export type SettingsPatchResult =
  | { ok: true; changes: Record<string, string>; merged: Settings }
  | { ok: false; errors: string[] };

/** Validate an admin patch (camelCase props). Returns DB key->string values to persist. */
export function validateSettingsPatch(patch: Record<string, unknown>, current: Settings): SettingsPatchResult {
  const errors: string[] = [];
  const changes: Record<string, string> = {};
  const merged: Record<string, unknown> = { ...current };
  for (const [prop, value] of Object.entries(patch)) {
    const spec = SETTING_SPECS.find((s) => s.prop === prop);
    if (!spec) {
      errors.push(`Unknown setting: ${prop}`);
      continue;
    }
    if (spec.type === 'int') {
      if (typeof value !== 'number' || !Number.isInteger(value) || value < spec.min! || value > spec.max!) {
        errors.push(`${prop} must be an integer between ${spec.min} and ${spec.max}`);
        continue;
      }
      merged[prop] = value;
      changes[spec.key] = String(value);
    } else if (spec.type === 'bool') {
      if (typeof value !== 'boolean') {
        errors.push(`${prop} must be true or false`);
        continue;
      }
      merged[prop] = value;
      changes[spec.key] = String(value);
    } else if (spec.type === 'enum') {
      if (typeof value !== 'string' || !spec.options!.includes(value)) {
        errors.push(`${prop} must be one of ${spec.options!.join(', ')}`);
        continue;
      }
      merged[prop] = value;
      changes[spec.key] = value;
    } else {
      if (typeof value !== 'string' || value.length > spec.maxLen!) {
        errors.push(`${prop} must be text up to ${spec.maxLen} characters`);
        continue;
      }
      merged[prop] = value.trim();
      changes[spec.key] = value.trim();
    }
  }
  const m = merged as unknown as Settings;
  if (m.minWordLength > m.maxWordLength) errors.push('minWordLength cannot be greater than maxWordLength');
  if (m.nicknameMinLength > m.nicknameMaxLength) errors.push('nicknameMinLength cannot be greater than nicknameMaxLength');
  return errors.length ? { ok: false, errors } : { ok: true, changes, merged: m };
}

/** Subset of settings safe and useful to expose to every browser. */
export function publicSettings(s: Settings) {
  return {
    minWordLength: s.minWordLength,
    maxWordLength: s.maxWordLength,
    synonymHints: s.synonymHints,
    letterHintEnabled: s.letterHintEnabled,
    hintTimeoutSeconds: s.hintTimeoutSeconds,
    keyboardLayout: s.keyboardLayout,
    keyboardSounds: s.keyboardSounds,
    chatEnabled: s.chatEnabled,
    musicEnabled: s.musicEnabled,
    leaderboardEnabled: s.leaderboardEnabled,
    maintenanceMode: s.maintenanceMode,
    nicknameMinLength: s.nicknameMinLength,
    nicknameMaxLength: s.nicknameMaxLength,
  };
}
