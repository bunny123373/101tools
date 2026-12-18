export interface SavedToolPreset<T = Record<string, unknown>> {
  id: string;
  label: string;
  values: T;
  createdAt: number;
}

const STORAGE_KEY = "balutools.presets.v1";
const MAX_PRESETS_PER_TOOL = 15;

type PresetStore = Record<string, SavedToolPreset[]>;

function readStore(): PresetStore {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as PresetStore;
  } catch {
    return {};
  }
}

function writeStore(store: PresetStore): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota / privacy mode storage errors gracefully.
  }
}

export function loadToolPresets<T = Record<string, unknown>>(
  toolId: string,
): SavedToolPreset<T>[] {
  const store = readStore();
  const list = store[toolId];
  if (!Array.isArray(list)) return [];
  const valid = list.filter(
    (item): item is SavedToolPreset =>
      Boolean(item) &&
      typeof item.id === "string" &&
      typeof item.label === "string" &&
      item.values !== undefined,
  );
  return valid as unknown as SavedToolPreset<T>[];
}

export function saveToolPreset<T = Record<string, unknown>>(
  toolId: string,
  label: string,
  values: T,
): SavedToolPreset<T>[] {
  const cleanLabel = label.trim().slice(0, 40);
  if (!cleanLabel) return loadToolPresets<T>(toolId);

  const store = readStore();
  const existing = loadToolPresets<T>(toolId).filter(
    (item) => item.label.toLowerCase() !== cleanLabel.toLowerCase(),
  );
  const nextItem: SavedToolPreset<T> = {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label: cleanLabel,
    values,
    createdAt: Date.now(),
  };
  const nextList = [nextItem, ...existing].slice(0, MAX_PRESETS_PER_TOOL);
  store[toolId] = nextList as SavedToolPreset[];
  writeStore(store);
  return nextList;
}

export function deleteToolPreset<T = Record<string, unknown>>(
  toolId: string,
  presetId: string,
): SavedToolPreset<T>[] {
  const store = readStore();
  const nextList = loadToolPresets<T>(toolId).filter((item) => item.id !== presetId);
  store[toolId] = nextList as SavedToolPreset[];
  writeStore(store);
  return nextList;
}
