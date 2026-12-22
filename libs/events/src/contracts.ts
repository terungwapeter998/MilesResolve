// Event payload contracts: one JSON Schema file per type and version (ADR-011). Only the keywords used by our contracts are
// implemented; an unknown keyword is an error so that a schema can never ask for a check that silently does not happen.
import { readFileSync } from "node:fs";

interface Schema {
  type?: string; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean;
  pattern?: string; enum?: unknown[]; maxLength?: number; $comment?: string;
}
const KNOWN = new Set(["type", "properties", "required", "additionalProperties", "pattern", "enum", "maxLength", "$comment"]);
const NAME = /^[a-z_]+\.[a-z_]+$/;

function load(type: string, version: number): Schema | undefined {
  if (!NAME.test(type) || !Number.isInteger(version) || version < 1) return undefined;
  try {
    return JSON.parse(readFileSync(new URL(`../contracts/${type}.v${version}.schema.json`, import.meta.url), "utf8"));
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return undefined;
    throw error;
  }
}

function check(schema: Schema, value: unknown, at: string, errors: string[]): void {
  for (const k of Object.keys(schema)) if (!KNOWN.has(k)) throw new Error(`unsupported schema keyword: ${k}`);
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return void errors.push(`${at}: not an object`);
    const record = value as Record<string, unknown>;
    const properties = schema.properties ?? {};
    for (const k of schema.required ?? []) if (!Object.hasOwn(record, k)) errors.push(`${at}.${k}: missing`);
    for (const [k, v] of Object.entries(record)) {
      if (Object.hasOwn(properties, k)) check(properties[k] as Schema, v, `${at}.${k}`, errors);
      else if (schema.additionalProperties === false) errors.push(`${at}.${k}: not allowed`);
    }
  } else if (schema.type === "string") {
    if (typeof value !== "string") return void errors.push(`${at}: not a string`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${at}: wrong format`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${at}: too long`);
    if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: not an allowed value`);
  } else {
    throw new Error(`unsupported schema type: ${schema.type}`);
  }
}

export function validateData(type: string, version: number, data: unknown): string[] {
  const schema = load(type, version);
  if (!schema) return [`${type} v${version}: no such contract`];
  const errors: string[] = [];
  check(schema, data, "data", errors);
  return errors;
}
