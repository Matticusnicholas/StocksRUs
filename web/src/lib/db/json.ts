// MariaDB's JSON type is internally LONGTEXT, so mysql2 returns json columns
// as strings. Use this helper anywhere we read a json column and expect a
// real object/array back.
export function parseJson<T = unknown>(v: unknown, fallback: T): T {
  if (v == null) return fallback;
  if (typeof v !== "string") return v as T;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}
