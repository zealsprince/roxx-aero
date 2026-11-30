export type SettingValue = string | number | boolean;

export interface Choice {
  readonly value: string;
  readonly label: string;
}

interface Common {
  readonly key: string;
  readonly title: string;
  readonly apply?: "line" | "restart";
}

export interface EnumSetting extends Common {
  readonly type: "enum";
  readonly choices: readonly Choice[];
  readonly default?: string;
}

export interface BoolSetting extends Common {
  readonly type: "bool";
  readonly default?: boolean;
}

export interface NumberSetting extends Common {
  readonly type: "number";
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly default?: number;
}

export type Setting = EnumSetting | BoolSetting | NumberSetting;

export type SettingsOf<M extends { readonly settings?: readonly Setting[] }> = M["settings"] extends
  readonly Setting[] ? {
    readonly [S in M["settings"][number] as S["key"]]: S extends EnumSetting ? S["choices"][number]["value"]
      : S extends BoolSetting ? boolean
      : number;
  }
  : Record<string, never>;

/** rox's limits: `MAX_SETTINGS`, `MAX_CHOICES`, `KEY_MAX`, `TEXT_MAX`, `VALUE_MAX`. */
export const MAX_SETTINGS = 32;
export const MAX_CHOICES = 32;
export const KEY_MAX = 32;
export const TEXT_MAX = 48;
export const VALUE_MAX = 64;

const KEY = /^[a-z][a-z0-9_]*$/;
/** Control characters and the bidi marks, embeddings, overrides and isolates rox refuses (`misleads`). */
export const MISLEADS = /[\p{Cc}؜‎‏‪-‮⁦-⁩]/u;

const bytes = (text: string) => new TextEncoder().encode(text).length;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function plain(text: unknown): string | null {
  if (typeof text !== "string" || text.trim() === "") return "is empty";
  if ([...text.trim()].length > TEXT_MAX) return `is over ${TEXT_MAX} characters`;
  if (MISLEADS.test(text)) return "has a control or direction character";
  return null;
}

export function accept(setting: Setting, value: unknown): SettingValue | undefined {
  switch (setting.type) {
    case "enum":
      return typeof value === "string" && setting.choices.some((c) => c.value === value) ? value : undefined;

    case "bool":
      return typeof value === "boolean" ? value : undefined;

    case "number": {
      if (!finite(value) || value < setting.min || value > setting.max) return undefined;
      if (setting.step === undefined) return value;

      const snapped = setting.min + Math.round((value - setting.min) / setting.step) * setting.step;
      return Math.min(Math.max(snapped, setting.min), setting.max);
    }
  }
}

export function defaultOf(setting: Setting): SettingValue {
  const given = setting.default === undefined ? undefined : accept(setting, setting.default);
  if (given !== undefined) return given;

  switch (setting.type) {
    case "enum":
      return setting.choices[0]?.value ?? "";
    case "bool":
      return false;
    case "number":
      return setting.min;
  }
}

export function valuesFor(
  settings: readonly Setting[],
  stored: Readonly<Record<string, unknown>> | null,
): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {};
  for (const setting of settings) {
    const picked = stored !== null && Object.hasOwn(stored, setting.key)
      ? accept(setting, stored[setting.key])
      : undefined;
    out[setting.key] = picked ?? defaultOf(setting);
  }
  return out;
}

export function badSettings(settings: unknown): string | null {
  if (settings === undefined) return null;
  if (!Array.isArray(settings)) return "settings is a list of settings";
  if (settings.length > MAX_SETTINGS) return `a renderer declares at most ${MAX_SETTINGS} settings`;

  const keys = new Set<string>();
  for (const [at, setting] of settings.entries()) {
    const name = isObject(setting) && typeof setting.key === "string" ? `"${setting.key}"` : `${at}`;
    const refuse = (why: string) => `setting ${name} ${why}`;
    if (!isObject(setting)) return refuse("isn't an object");

    const key = setting.key;
    if (typeof key !== "string" || !KEY.test(key) || bytes(key) > KEY_MAX) {
      return refuse(
        `has a key that isn't a lowercase letter, then lowercase letters, digits and underscores, ${KEY_MAX} bytes at most`,
      );
    }
    if (keys.has(key)) return refuse("has the same key as one before it");
    keys.add(key);

    const title = plain(setting.title);
    if (title !== null) return refuse(`has a title that ${title}`);

    if (setting.apply !== undefined && setting.apply !== "line" && setting.apply !== "restart") {
      return refuse("has an apply that isn't line or restart");
    }

    const ranged = "min" in setting || "max" in setting || "step" in setting;
    switch (setting.type) {
      case "enum": {
        if (ranged) return refuse("is an enum with a min, max or step");

        const choices = setting.choices;
        if (!Array.isArray(choices) || choices.length === 0 || choices.length > MAX_CHOICES) {
          return refuse(`needs 1 to ${MAX_CHOICES} choices`);
        }

        const values = new Set<string>();
        for (const choice of choices) {
          const value = isObject(choice) ? choice.value : undefined;
          if (typeof value !== "string" || value === "" || bytes(value) > VALUE_MAX || MISLEADS.test(value)) {
            return refuse(
              `has a choice value that's empty, over ${VALUE_MAX} bytes or holds a control character`,
            );
          }
          if (values.has(value)) return refuse(`offers the choice "${value}" twice`);
          values.add(value);

          const label = plain(isObject(choice) ? choice.label : undefined);
          if (label !== null) return refuse(`has a choice label that ${label}`);
        }
        break;
      }

      case "bool":
        if (ranged || "choices" in setting) return refuse("is a bool with choices or a range");
        break;

      case "number": {
        if ("choices" in setting) return refuse("is a number with choices");
        if (!finite(setting.min) || !finite(setting.max)) {
          return refuse("is a number without a min and a max");
        }
        if (!(setting.min < setting.max)) return refuse("has a range that isn't min below max");
        if (setting.step !== undefined && !(finite(setting.step) && setting.step > 0)) {
          return refuse("has a step that isn't above 0");
        }
        break;
      }

      default:
        return refuse(`has the type ${JSON.stringify(setting.type)}: rox knows enum, bool and number`);
    }

    if (
      setting.default !== undefined && accept(setting as unknown as Setting, setting.default) === undefined
    ) {
      return refuse(`has a default it doesn't take: ${JSON.stringify(setting.default)}`);
    }
  }

  return null;
}

export function changedKeys(
  before: Readonly<Record<string, SettingValue>>,
  after: Readonly<Record<string, SettingValue>>,
): string[] {
  return Object.keys(after).filter((key) => before[key] !== after[key]);
}
